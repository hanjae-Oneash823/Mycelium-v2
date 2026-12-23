import { invoke } from '@tauri-apps/api/core';
import type Database from '@tauri-apps/plugin-sql';
import { getDb } from '../db/client';
import { dirname, titleFromPath } from './noteTitle';
import { extractLegacyFrontmatter } from './parseFrontmatter';
import { parseHubBlock } from './parseHubBlock';
import { CANVAS_EXTENSION } from './canvasTypes';
import { canvasLinks, canvasSearchableBody, parseCanvasDocument } from './parseCanvas';
import { DOC_EXTENSION, docSearchableText, parseDocFile } from './docTypes';
import { countWords, parseInlineTags, parseLinks } from './parseLinksAndTags';
import { runTransaction } from '../db/transaction';
import { indexNote } from './noteIndex';
import type { ParsedNote } from './types';
import { removeLabFile, syncLabFile } from '../lab/labIndex';
import { isLabPath } from '../lab/labFormat';

/** Non-cryptographic hash, fast, sufficient for "did this file's bytes change." */
function hashContent(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

interface ParseNoteResult {
  note: ParsedNote;
  /** Present only when a legacy frontmatter block carried an `id` — the
   *  caller passes this straight through to `upsertParsedNote` as a known
   *  id instead of letting `noteIdFor` rediscover it via hash-matching. */
  legacyId: string | undefined;
  /** A legacy `---` block was found and stripped from `body` — the caller
   *  writes the cleaned body back to disk once. */
  strippedLegacyBlock: boolean;
}

/**
 * Parses a note's raw file contents. If a legacy frontmatter block is
 * present (every note written before this app stopped embedding one), its
 * `id`/`created` are extracted for identity resolution and the block itself
 * is stripped — `body` going forward is always frontmatter-free.
 */
function parseNote(raw: string, path: string): ParseNoteResult {
  const { legacy, body, found } = extractLegacyFrontmatter(raw);
  const now = new Date().toISOString();
  const hubConfig = parseHubBlock(body);

  const note: ParsedNote = {
    created: legacy.created ?? now,
    modified: now,
    body,
    title: titleFromPath(path),
    wordCount: countWords(body),
    contentHash: hashContent(body),
    links: parseLinks(body),
    tags: parseInlineTags(body),
    isHub: hubConfig !== null,
    hubFolder: hubConfig ? hubConfig.folder ?? dirname(path) : null,
    hubRecursive: hubConfig?.recursive ?? true,
    isCanvas: false,
  };

  return { note, legacyId: legacy.id, strippedLegacyBlock: found };
}

/**
 * Parses a `.axcanvas` file's raw JSON text into the same `ParsedNote` shape
 * `parseNote` produces for markdown — see `parseCanvas.ts` for how cards'
 * inline wikilinks and arrows become `note.links`. `content_hash` is over
 * the *whole* raw JSON (not just searchable text), so two canvases with
 * identical card prose but different arrows/positions never look identical
 * to `noteIdFor`'s rename-matching. Can throw (invalid JSON, unknown
 * version) — callers must not let that escape into the sync loop, the same
 * "one malformed file can't break the whole vault" guarantee `parseNote`
 * gives markdown notes.
 */
function parseCanvasNote(raw: string, path: string): ParsedNote {
  const doc = parseCanvasDocument(raw);
  const now = new Date().toISOString();
  const searchableBody = canvasSearchableBody(doc);

  return {
    created: now,
    modified: now,
    body: searchableBody,
    title: titleFromPath(path),
    wordCount: countWords(searchableBody),
    contentHash: hashContent(raw),
    links: canvasLinks(doc),
    tags: parseInlineTags(searchableBody),
    isHub: false,
    hubFolder: null,
    hubRecursive: true,
    isCanvas: true,
  };
}

/** A `.axdoc` file indexed as its plain text (search + word count); documents
 *  carry no wikilinks or tags in v1. Can throw on malformed JSON — see the
 *  caller's skip-and-log guard. */
function parseDocNote(raw: string, path: string): ParsedNote {
  const text = docSearchableText(parseDocFile(raw).content);
  const now = new Date().toISOString();
  return {
    created: now,
    modified: now,
    body: text,
    title: titleFromPath(path),
    wordCount: countWords(text),
    contentHash: hashContent(raw),
    links: [],
    tags: [],
    isHub: false,
    hubFolder: null,
    hubRecursive: true,
    isCanvas: false,
  };
}

/**
 * Reads, parses, and indexes one absolute path inside the vault. Strips a
 * legacy frontmatter block if one is found (writing the file once), then
 * upserts notes/tags/note_tags/links/notes_fts. Never throws on a single
 * malformed file — a body is just a body now, so there's nothing left that
 * can fail to parse.
 */
export async function syncFile(vaultRoot: string, absolutePath: string): Promise<void> {
  // PDFs are tracked by the watcher but never indexed (pdf/pdfFiles.ts lists them from disk).
  if (absolutePath.endsWith('.pdf')) return;
  const db = await getDb(vaultRoot);
  const raw = await readNoteOrNull(absolutePath);
  if (raw === null) return;
  await syncRawContent(db, vaultRoot, absolutePath, raw);
}

/**
 * Same as `syncFile`, but for an app-initiated rename (title field, folder-
 * tree drag): `renameEngine.ts` already knows the exact id of the note being
 * renamed, so this skips `noteIdFor`'s hash-matching entirely — no need
 * to guess an answer that's already known.
 */
export async function syncFileAsRename(
  vaultRoot: string,
  absolutePath: string,
  knownId: string,
): Promise<void> {
  const db = await getDb(vaultRoot);
  const raw = await readNoteOrNull(absolutePath);
  if (raw === null) return;
  await syncRawContent(db, vaultRoot, absolutePath, raw, knownId);
}

async function readNoteOrNull(absolutePath: string): Promise<string | null> {
  try {
    return await invoke<string>('read_note', { path: absolutePath });
  } catch {
    // file vanished between the change event and this read; the remove path
    // (syncRemoved) or the next reconciliation pass handles it
    return null;
  }
}

async function syncRawContent(
  db: Database,
  vaultRoot: string,
  absolutePath: string,
  raw: string,
  knownId?: string,
): Promise<void> {
  // Lab files are indexed only for the Lab notebook view, never as notes (see db/migrations/lab/0001_lab.sql).
  const relativePath = toRelativePath(vaultRoot, absolutePath);
  if (isLabPath(relativePath)) {
    await syncLabFile(db, relativePath, raw);
    return;
  }

  if (absolutePath.endsWith(CANVAS_EXTENSION)) {
    let note: ParsedNote;
    try {
      note = parseCanvasNote(raw, absolutePath);
    } catch (error) {
      // A malformed canvas file must not abort the rest of the sync
      // batch/reconcile loop (reconcile.ts/rebuildIndex iterate every vault
      // file with no per-file try/catch of their own) — skip indexing this
      // one file and surface the failure for the user to notice/fix.
      console.error(`[vault] skipping malformed canvas file "${absolutePath}":`, error);
      return;
    }
    await upsertParsedNote(db, vaultRoot, absolutePath, note, knownId);
    return;
  }

  if (absolutePath.endsWith(DOC_EXTENSION)) {
    try {
      await upsertParsedNote(db, vaultRoot, absolutePath, parseDocNote(raw, absolutePath), knownId);
    } catch (error) {
      // Same one-malformed-file-can't-break-the-batch guarantee as canvases.
      console.error(`[vault] skipping malformed document file "${absolutePath}":`, error);
    }
    return;
  }

  const { note, legacyId, strippedLegacyBlock } = parseNote(raw, absolutePath);

  if (strippedLegacyBlock) {
    await invoke('write_note', { path: absolutePath, content: note.body });
  }

  await upsertParsedNote(db, vaultRoot, absolutePath, note, knownId ?? legacyId);
}

export async function syncRemoved(vaultRoot: string, absolutePath: string): Promise<void> {
  const db = await getDb(vaultRoot);
  const relativePath = toRelativePath(vaultRoot, absolutePath);
  if (isLabPath(relativePath)) {
    await removeLabFile(db, relativePath);
    return;
  }
  await db.execute('UPDATE notes SET is_deleted = 1 WHERE path = ?', [relativePath]);
  markStructureChanged();
}

async function upsertParsedNote(
  db: Database,
  vaultRoot: string,
  absolutePath: string,
  note: ParsedNote,
  knownId: string | undefined,
): Promise<void> {
  if (await indexNote(db, runTransaction, toRelativePath(vaultRoot, absolutePath), note, knownId)) markStructureChanged();
}

let hasStructureChanged = false;

/** Notes, titles, tags or links changed in the index (not just a note's text), by a file change or by the app itself. */
export function markStructureChanged(): void {
  hasStructureChanged = true;
}

/** Whether that happened since the last call; vaultStore.ts asks after each watcher batch to decide which panels reload. */
export function takeStructureChange(): boolean {
  const hadChange = hasStructureChanged;
  hasStructureChanged = false;
  return hadChange;
}

export function toRelativePath(vaultRoot: string, absolutePath: string): string {
  return absolutePath.startsWith(vaultRoot)
    ? absolutePath.slice(vaultRoot.length).replace(/^\/+/, '')
    : absolutePath;
}
