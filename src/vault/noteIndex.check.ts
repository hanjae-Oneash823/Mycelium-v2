// Runs the real indexing SQL against an in-memory SQLite with the real schema:
//   node --experimental-strip-types --no-warnings src/vault/noteIndex.check.ts
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import type Database from '@tauri-apps/plugin-sql';
import type { SqlStatement } from '../db/transaction.ts';
import { resolveLinkTarget } from './aliasResolution.ts';
import { indexNote } from './noteIndex.ts';
import type { ParsedNote } from './types.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`noteIndex check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const sqlite = new DatabaseSync(':memory:');
sqlite.exec('PRAGMA foreign_keys = ON');
sqlite.exec(readFileSync(new URL('../db/migrations/0001_init.sql', import.meta.url), 'utf8'));
sqlite.exec('ALTER TABLE notes ADD COLUMN is_canvas INTEGER NOT NULL DEFAULT 0'); // ensureColumn in db/client.ts
const all = (sql: string, params: readonly unknown[] = []) => sqlite.prepare(sql).all(...(params as never[])).map((row) => ({ ...row }));
const db = { select: async (sql: string, params?: unknown[]) => all(sql, params) } as unknown as Database;
let transactions = 0;
const run = async (_db: Database, statements: readonly SqlStatement[]) => {
  transactions += 1;
  sqlite.exec('BEGIN');
  for (const [sql, values] of statements) sqlite.prepare(sql).run(...(values as never[]));
  sqlite.exec('COMMIT');
};

function save(path: string, body: string, links: string[] = [], tags: string[] = [], extra: Partial<ParsedNote> = {}, knownId?: string): Promise<boolean> {
  return indexNote(db, run, path, {
    created: `created-${body}`, modified: '2026-01-01', body, title: (path.split('/').pop() ?? path).replace(/\.md$/, ''), wordCount: 1, contentHash: `hash-${body}`,
    links: links.map((targetRaw, position) => ({ targetRaw, position })), tags, isHub: false, hubFolder: null, hubRecursive: true, isCanvas: false, ...extra,
  }, knownId);
}
const idOf = (path: string) => (all('SELECT id FROM notes WHERE path = ? AND is_deleted = 0', [path])[0] as { id: string } | undefined)?.id ?? null;
const targets = (path: string) => all('SELECT target_raw, target_id FROM links WHERE source_id = ? ORDER BY position', [idOf(path)]).map((row) => Object.values(row));
const tombstone = (path: string) => sqlite.prepare('UPDATE notes SET is_deleted = 1 WHERE path = ?').run(path);

equal(await save('A.md', 'one', ['B', 'A', 'Missing'], ['x', 'x/y']), true, 'a new note is a change');
equal(targets('A.md'), [['B', null], ['A', idOf('A.md')], ['Missing', null]], 'a new note can link to itself');
equal(await save('B.md', 'bee'), true, 'B is new');
equal(targets('A.md')[0], ['B', idOf('B.md')], 'a link waiting for B now points to it');

transactions = 0;
equal(await save('A.md', 'two', ['Missing', 'B', 'A'], ['x/y', 'x']), false, 'editing only the text (order and positions too) is not a change');
equal(transactions, 1, 'an ordinary save is one transaction');
equal(all('SELECT created, content_hash FROM notes WHERE path = ?', ['A.md']), [{ created: 'created-one', content_hash: 'hash-two' }], 'created is kept');
equal(all("SELECT body, tags FROM notes_fts WHERE notes_fts MATCH 'two'"), [{ body: 'two', tags: 'x/y x' }], 'search has the new text once');
equal(all('SELECT COUNT(*) AS n FROM notes_fts'), [{ n: 2 }], 'and not the old one');

equal(await save('A.md', 'two', ['B', 'A', 'Missing'], ['x']), true, 'a removed tag is a change');
equal(all('SELECT t.name FROM note_tags nt JOIN tags t ON t.id = nt.tag_id'), [{ name: 'x' }], 'tags are replaced');
equal(await save('A.md', 'two', ['B', 'A'], ['x']), true, 'a removed link is a change');
equal(await save('A.md', 'two', ['B', 'A'], ['x'], { isHub: true, hubFolder: '' }), true, 'becoming a hub is a change');

// Renames: the id survives, and links to the old title still work.
const id = idOf('B.md') ?? undefined;
tombstone('B.md');
equal(await save('sub/C.md', 'bee'), true, 'an outside rename is a change');
equal(idOf('sub/C.md'), id, 'matched to the old note by content');
equal((await resolveLinkTarget(db, 'B')).status, 'stale', 'the old title resolves through its alias');
equal((await resolveLinkTarget(db, 'sub/C')).targetId, id, 'by path');
await save('sub/D.md', 'bee', [], [], {}, id);
equal([idOf('sub/D.md'), idOf('sub/C.md')], [id, null], 'an app rename uses the id it was given');

// A second note with the same title makes the link ambiguous, including from the new note itself.
await save('other/D.md', 'dee', ['D', 'other/D']);
equal(targets('other/D.md'), [['D', null], ['other/D', idOf('other/D.md')]], 'ambiguous title, exact path');
equal((await resolveLinkTarget(db, 'D')).candidates.length, 2, 'both are offered');

// Another id already sits on the path.
await save('A.md', 'three', [], [], {}, 'forced-id');
equal([idOf('A.md'), all("SELECT COUNT(*) AS n FROM notes WHERE path = 'A.md'")], ['forced-id', [{ n: 1 }]], 'the stale row is retired');
equal(all('SELECT COUNT(*) AS n FROM notes_fts'), [{ n: 3 }], 'with its search text');

console.log('noteIndex: ok');
