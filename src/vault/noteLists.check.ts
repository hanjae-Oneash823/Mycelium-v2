import type { NoteSummary } from '../db/queries/notes.ts';
import { keepListing, shareNotes, sharePaths } from './noteLists.ts';

function expect(isOk: boolean, message: string): void {
  if (!isOk) throw new Error(message);
}

const note = (id: string, change: Partial<NoteSummary> = {}): NoteSummary => ({
  id, path: `${id}.md`, title: id, modified: '2026-01-01', needsAttention: false, isHub: false, isCanvas: false, isPdf: false, ...change,
});
const before = [note('a'), note('b')];

expect(shareNotes(before, [note('a'), note('b')]) === before, 'an identical re-read keeps the list itself');
const saved = shareNotes(before, [note('a'), note('b', { modified: '2026-01-02' })]);
expect(saved !== before && saved[0] === before[0] && saved[1] !== before[1], 'only the saved note gets a new object');
expect(shareNotes(before, [note('b'), note('a')]) !== before, 'a new order is a new list');
expect(shareNotes(before, [note('a')]).length === 1, 'a removed note goes');

expect(keepListing(before, saved) === before, 'an edit time alone does not change a listing');
expect(keepListing(before, [note('b'), note('a')]) === before, 'nor does the order');
expect(keepListing(before, [note('a'), note('b', { title: 'c' })]) !== before, 'a rename does');
expect(keepListing(before, [note('a'), note('b', { sizeBytes: 5 })]) !== before, 'so does a field that was missing');
expect(keepListing(before, [...before, note('c')]) !== before, 'and an added note');

const paths = ['A', 'A/B'];
expect(sharePaths(paths, ['A', 'A/B']) === paths && sharePaths(paths, ['A']) !== paths, 'folder paths keep their list while equal');
console.log('note list checks passed');
