import type { NoteSummary } from '../db/queries/notes';

function isSameNote(a: NoteSummary, b: NoteSummary, isEditTimeIgnored: boolean): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof NoteSummary>;
  return [...keys].every((key) => a[key] === b[key] || (isEditTimeIgnored && key === 'modified'));
}

/** `next`, reusing every object of `previous` that is unchanged — and `previous` itself when nothing changed at all,
 *  so a re-read of the index only re-renders what shows a note that really differs. */
export function shareNotes(previous: NoteSummary[], next: NoteSummary[]): NoteSummary[] {
  const byId = new Map(previous.map((note) => [note.id, note]));
  const shared = next.map((note) => {
    const before = byId.get(note.id);
    return before && isSameNote(before, note, false) ? before : note;
  });
  return shared.length === previous.length && shared.every((note, index) => note === previous[index]) ? previous : shared;
}

/** `previous` when `next` lists the same files, whatever their edit times or order (the index is ordered by edit time).
 *  For the lists that sort by name themselves: saving a note then leaves them alone. */
export function keepListing(previous: NoteSummary[], next: NoteSummary[]): NoteSummary[] {
  if (previous.length !== next.length) return next;
  const byId = new Map(next.map((note) => [note.id, note]));
  const isSame = previous.every((note) => {
    const after = byId.get(note.id);
    return after !== undefined && isSameNote(note, after, true);
  });
  return isSame ? previous : next;
}

/** `previous` when `next` holds the same paths in the same order. */
export function sharePaths(previous: string[], next: string[]): string[] {
  return previous.length === next.length && previous.every((path, index) => path === next[index]) ? previous : next;
}
