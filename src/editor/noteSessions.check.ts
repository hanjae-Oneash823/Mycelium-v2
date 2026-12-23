// Run: node --experimental-strip-types --no-warnings src/editor/noteSessions.check.ts
import { history, undo } from '@codemirror/commands';
import { EditorState, Facet, type Transaction } from '@codemirror/state';
import { MAX_SESSIONS, smallestChange, storeNoteSession, takeNoteSession, withExtensions, type DiskState, type NoteSession } from './noteSessions.ts';

function eq(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
}

// Undo history and cursor survive the swap to a new editor's extensions; the old ones are gone.
const owner = Facet.define<string>();
const typed = EditorState.create({ doc: 'one', extensions: [history(), owner.of('old editor')] })
  .update({ changes: { from: 3, insert: ' two' }, selection: { anchor: 7 }, userEvent: 'input.type' }).state;
const revived = withExtensions(typed, [history(), owner.of('new editor')]);
eq([revived.doc.toString(), revived.selection.main.head, revived.facet(owner)], ['one two', 7, ['new editor']], 'revived');
let undone = revived;
undo({ state: revived, dispatch: (transaction: Transaction) => { undone = transaction.state; } });
eq(undone.doc.toString(), 'one', 'undo reaches back past the switch');

for (const [before, after] of [['', 'a'], ['a', ''], ['same', 'same'], ['aaa', 'aa'], ['aa', 'aaa'], ['a [[Old]] b', 'a [[New name]] b'], ['식물', '식물학']]) {
  const { from, to, insert } = smallestChange(before, after);
  eq(before.slice(0, from) + insert + before.slice(to), after, `change ${before} to ${after}`);
}
eq(smallestChange('a [[Old]] b', 'a [[New]] b'), { from: 4, to: 7, insert: 'New' }, 'only the middle changes');

const session = (disk: DiskState): NoteSession => ({ tabs: [], activeTab: 0, scroll: null, disk: Promise.resolve(disk) });
const saved = session({ text: 'x', isUnsaved: false });
const filled = Array.from({ length: MAX_SESSIONS }, (_, index) => String(index + 1));
for (const path of [...filled, '1', 'one more']) storeNoteSession(path, saved);
eq([takeNoteSession('2'), takeNoteSession('1') === saved, takeNoteSession('1')], [null, true, null], 'the longest-left one is dropped, and taking removes it');
storeNoteSession('renamed', session({ text: null, isUnsaved: false }));
storeNoteSession('failed', session({ text: null, isUnsaved: true }));
await Promise.resolve();
eq([takeNoteSession('renamed') === null, takeNoteSession('failed') === null], [true, false], 'a vanished file is forgotten, unsaved edits are not');

console.log('noteSessions: ok');
