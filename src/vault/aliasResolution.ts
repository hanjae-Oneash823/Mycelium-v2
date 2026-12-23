import type Database from '@tauri-apps/plugin-sql';

export type LinkResolutionStatus = 'resolved' | 'stale' | 'ambiguous' | 'broken';

export interface LinkCandidate {
  id: string;
  path: string;
  title: string;
}

export interface LinkResolution {
  targetId: string | null;
  status: LinkResolutionStatus;
  /** The matching note(s): one for 'resolved'/'stale', several for
   *  'ambiguous', empty for 'broken'. Lets UI (e.g. a chip's click-to-relink
   *  or click-to-disambiguate affordance) show a candidate's current title
   *  and path without a second query. */
  candidates: LinkCandidate[];
}

const RESOLVED_NONE: LinkResolution = { targetId: null, status: 'broken', candidates: [] };

/**
 * Single source of truth for turning a raw `[[target]]` string into a note,
 * shared by index-time link resolution (syncEngine) and live editor UI
 * (link chips, autocomplete) so the two never diverge on what counts as
 * resolved/ambiguous/broken.
 *
 * Resolution order:
 * 1. Path-qualified target ("Subfolder/Title") — the portable, git-diffable
 *    way a user (or the disambiguation UI) pins an otherwise-ambiguous link
 *    to one specific note, entirely within the file's own text.
 * 2. Plain title match against current notes.
 * 3. `note_aliases` fallback — a title that belonged to a note before a
 *    rename still resolves for one cycle ('stale': works, but a rename
 *    propagation pass would clean it up).
 */
export async function resolveLinkTarget(db: Database, targetRaw: string): Promise<LinkResolution> {
  return (await resolveLinkTargets(db, [targetRaw])).get(targetRaw) ?? RESOLVED_NONE;
}

interface MatchRow extends LinkCandidate {
  target: string;
  step: 'path' | 'title' | 'alias';
}

/** `resolveLinkTarget` for many targets in one query; keyed by the raw strings passed in. */
export async function resolveLinkTargets(db: Database, targetsRaw: readonly string[]): Promise<Map<string, LinkResolution>> {
  const wanted = [...new Set(targetsRaw.map((raw) => raw.trim()).filter(Boolean))];
  if (wanted.length === 0) return new Map(targetsRaw.map((raw) => [raw, RESOLVED_NONE]));

  const rows = await db.select<MatchRow[]>(
    `WITH wanted AS (SELECT json_extract(value, '$[0]') AS target, json_extract(value, '$[1]') AS path FROM json_each(?))
     SELECT w.target, 'path' AS step, n.id, n.path, n.title FROM wanted w
       JOIN notes n ON n.is_deleted = 0 AND (n.path = w.path OR n.path LIKE '%/' || w.path)
     UNION ALL
     SELECT w.target, 'title', n.id, n.path, n.title FROM wanted w
       JOIN notes n ON n.is_deleted = 0 AND n.title = w.target
     UNION ALL
     SELECT w.target, 'alias', n.id, n.path, n.title FROM wanted w
       JOIN note_aliases a ON a.old_title = w.target
       JOIN notes n ON n.id = a.note_id AND n.is_deleted = 0`,
    // No slash, no path to match: a null path matches nothing.
    [JSON.stringify(wanted.map((target) => [target, target.includes('/') ? (target.endsWith('.md') ? target : `${target}.md`) : null]))],
  );

  const resolve = (target: string): LinkResolution => {
    // The first step with any match decides. A target with a slash that matches
    // no path could just be a title that happens to contain one.
    for (const step of ['path', 'title', 'alias'] as const) {
      const candidates = rows.filter((row) => row.target === target && row.step === step).map(({ id, path, title }) => ({ id, path, title }));
      if (candidates.length > 1) return { targetId: null, status: 'ambiguous', candidates };
      if (candidates.length === 1) return { targetId: candidates[0].id, status: step === 'alias' ? 'stale' : 'resolved', candidates };
    }
    return RESOLVED_NONE;
  };
  const byTarget = new Map(wanted.map((target) => [target, resolve(target)]));
  return new Map(targetsRaw.map((raw) => [raw, byTarget.get(raw.trim()) ?? RESOLVED_NONE]));
}

/** Vault-relative path with the `.md` extension stripped, for use as a
 *  path-qualified disambiguator in link text (e.g. "Subfolder/Title"). */
export function pathQualifiedTarget(path: string): string {
  return path.replace(/\.md$/, '');
}
