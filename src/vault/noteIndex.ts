import type Database from '@tauri-apps/plugin-sql';
import { ulid } from 'ulid';
import type { SqlStatement } from '../db/transaction.ts';
import { pathQualifiedTarget, resolveLinkTargets } from './aliasResolution.ts';
import type { ParsedNote } from './types.ts';

/** `runTransaction` from db/transaction.ts; passed in so the check can run without the app. */
type RunTransaction = (db: Database, statements: readonly SqlStatement[]) => Promise<void>;

interface IndexedNote {
  id: string;
  path: string;
  title: string;
  content_hash: string;
  is_deleted: number;
  is_hub: number;
  hub_folder: string | null;
  hub_recursive: number;
}

/**
 * Figures out which note (if any) a freshly-synced file corresponds to, so a
 * rename doesn't look like "old note deleted, new note created" downstream.
 *
 * 1. The caller already knows (an app rename, or a legacy frontmatter id).
 * 2. A live row already at this exact path — an ordinary edit.
 * 3. Else, exactly one tombstoned row sharing this content hash — a rename
 *    (covers both a live external rename and one discovered at startup
 *    reconciliation; a same-batch external rename tombstones the old path
 *    before this runs — see vaultStore.ts's ordering).
 * 4. Multiple tombstoned matches (e.g. several empty notes) — ambiguous,
 *    don't guess. Otherwise a genuinely new note; mint a fresh id.
 */
function noteIdFor(rows: readonly IndexedNote[], path: string, contentHash: string, knownId: string | undefined): string {
  if (knownId) return knownId;
  const atPath = rows.find((row) => row.path === path && row.is_deleted === 0);
  if (atPath) return atPath.id;
  const tombstoned = rows.filter((row) => row.is_deleted === 1 && row.content_hash === contentHash);
  return tombstoned.length === 1 ? tombstoned[0].id : ulid();
}

function noteRowStatements(id: string, path: string, note: ParsedNote, existing: IndexedNote | undefined): SqlStatement[] {
  // Same id at a new path: an internal or external rename. Preserve the
  // old title as an alias so existing [[Old Title]] references still
  // resolve for one more cycle (see note_aliases in the schema).
  const alias: SqlStatement[] = existing && existing.path !== path
    ? [['INSERT INTO note_aliases (note_id, old_title) VALUES (?, ?)', [id, existing.title]]]
    : [];
  return [
    ...alias,
    // A stale row can already occupy this path under a *different* id — e.g.
    // two syncs raced on a brand-new file. This file's own resolved id is
    // authoritative; retire the stale row so this insert doesn't collide with
    // it on the `path` UNIQUE constraint. The delete cascades to tags, links
    // and aliases, but notes_fts is a virtual table with no real FK.
    ['DELETE FROM notes_fts WHERE id IN (SELECT id FROM notes WHERE path = ? AND id != ?)', [path, id]],
    ['DELETE FROM notes WHERE path = ? AND id != ?', [path, id]],
    [
      `INSERT INTO notes (id, path, title, created, modified, content_hash, synced_at_ms, word_count, is_deleted, needs_attention, is_hub, hub_folder, hub_recursive, is_canvas)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         path = excluded.path,
         title = excluded.title,
         modified = excluded.modified,
         content_hash = excluded.content_hash,
         synced_at_ms = excluded.synced_at_ms,
         word_count = excluded.word_count,
         is_deleted = 0,
         needs_attention = 0,
         is_hub = excluded.is_hub,
         hub_folder = excluded.hub_folder,
         hub_recursive = excluded.hub_recursive,
         is_canvas = excluded.is_canvas`,
      [
        // `created` isn't in the update list: a row found by id keeps its real creation date across edits and renames.
        id, path, note.title, note.created, note.modified, note.contentHash, Date.now(), note.wordCount,
        note.isHub ? 1 : 0, note.hubFolder, note.hubRecursive ? 1 : 0, note.isCanvas ? 1 : 0,
      ],
    ],
  ];
}

type ResolvedLink = [targetRaw: string, targetId: string | null, position: number];

function contentStatements(id: string, note: ParsedNote, links: readonly ResolvedLink[]): SqlStatement[] {
  const tags = JSON.stringify(note.tags);
  return [
    ['DELETE FROM note_tags WHERE note_id = ?', [id]],
    ['INSERT OR IGNORE INTO tags (name) SELECT value FROM json_each(?)', [tags]],
    ['INSERT OR IGNORE INTO note_tags (note_id, tag_id) SELECT ?, id FROM tags WHERE name IN (SELECT value FROM json_each(?))', [id, tags]],
    ['DELETE FROM links WHERE source_id = ?', [id]],
    // The target is looked up again because it may have been deleted since it was resolved.
    [
      `INSERT INTO links (source_id, target_id, target_raw, position)
       SELECT ?, (SELECT id FROM notes WHERE id = json_extract(value, '$[1]')), json_extract(value, '$[0]'), json_extract(value, '$[2]') FROM json_each(?)`,
      [id, JSON.stringify(links)],
    ],
    ['DELETE FROM notes_fts WHERE id = ?', [id]],
    ['INSERT INTO notes_fts (id, title, body, tags) VALUES (?, ?, ?, ?)', [id, note.title, note.body, note.tags.join(' ')]],
  ];
}

/**
 * A link recorded before its target note existed yet (e.g. during a
 * full-vault rebuild, if the referencing file happens to sync before the
 * one it points to) is left with `target_id IS NULL` and nothing ever
 * revisits it once the target shows up later in the same pass — this note
 * finishing its own sync is the trigger to re-check anything that was
 * specifically waiting on it. Returns whether any link changed.
 */
async function reresolveIncomingLinks(db: Database, run: RunTransaction, path: string, title: string): Promise<boolean> {
  const pending = await db.select<{ target_raw: string }[]>(
    'SELECT DISTINCT target_raw FROM links WHERE target_id IS NULL AND target_raw IN (?, ?)',
    [title, pathQualifiedTarget(path)],
  );
  if (pending.length === 0) return false;
  const resolutions = await resolveLinkTargets(db, pending.map((row) => row.target_raw));
  const updates = [...resolutions].flatMap(([targetRaw, { targetId }]): SqlStatement[] =>
    targetId ? [['UPDATE links SET target_id = ? WHERE target_raw = ? AND target_id IS NULL', [targetId, targetRaw]]] : []);
  if (updates.length === 0) return false;
  await run(db, updates);
  return true;
}

const hasSameItems = (a: readonly string[], b: readonly string[]): boolean => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const linkKeys = (links: readonly (readonly unknown[])[]): string[] => links.map(([targetRaw, targetId]) => JSON.stringify([targetRaw, targetId]));

/**
 * Writes one parsed file to the index. Returns whether anything other than its text changed: its
 * path, tags, hub settings or links (its own, or ones that were waiting for it).
 */
export async function indexNote(db: Database, run: RunTransaction, path: string, note: ParsedNote, knownId?: string): Promise<boolean> {
  const rows = await db.select<IndexedNote[]>(
    `SELECT id, path, title, content_hash, is_deleted, is_hub, hub_folder, hub_recursive FROM notes
     WHERE path = ? OR id = ? OR (is_deleted = 1 AND content_hash = ?)`,
    [path, knownId ?? null, note.contentHash],
  );
  const id = noteIdFor(rows, path, note.contentHash, knownId);
  const existing = rows.find((row) => row.id === id);
  const isInPlace = existing !== undefined && existing.path === path && existing.is_deleted === 0;

  // Links resolve against the notes table, so a new or moved note has to be in it first (it may link to itself).
  const rowStatements = noteRowStatements(id, path, note, existing);
  if (!isInPlace) await run(db, rowStatements);

  // Ambiguous (multiple candidates) and broken (zero candidates) both leave
  // target_id NULL rather than guessing; 'stale' (resolved via note_aliases)
  // still gets a real target_id — it works, it just came from a pre-rename title.
  const [resolutions, [before]] = await Promise.all([
    resolveLinkTargets(db, note.links.map((link) => link.targetRaw)),
    db.select<{ tags: string; links: string }[]>(
      `SELECT (SELECT json_group_array(t.name) FROM note_tags nt JOIN tags t ON t.id = nt.tag_id WHERE nt.note_id = ?) AS tags,
              (SELECT json_group_array(json_array(target_raw, target_id)) FROM links WHERE source_id = ?) AS links`,
      [id, id],
    ),
  ]);
  const links = note.links.map(({ targetRaw, position }): ResolvedLink => [targetRaw, resolutions.get(targetRaw)?.targetId ?? null, position]);
  await run(db, [...(isInPlace ? rowStatements : []), ...contentStatements(id, note, links)]);
  const hasFixedIncoming = await reresolveIncomingLinks(db, run, path, note.title);

  return !isInPlace || hasFixedIncoming
    || existing.is_hub !== (note.isHub ? 1 : 0) || existing.hub_folder !== note.hubFolder || existing.hub_recursive !== (note.hubRecursive ? 1 : 0)
    || !hasSameItems(JSON.parse(before.tags) as string[], note.tags)
    || !hasSameItems(linkKeys(JSON.parse(before.links) as unknown[][]), linkKeys(links));
}
