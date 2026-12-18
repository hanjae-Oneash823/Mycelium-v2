/** Smallest share of the split one column or row can be dragged down to. */
export const MIN_PANE_FRACTION = 0.15;

export interface SplitGrid {
  columns: number;
  rows: number;
}

/** Two or three panes sit side by side; four make a 2×2 grid. */
export function gridFor(paneCount: number): SplitGrid {
  return paneCount === 4 ? { columns: 2, rows: 2 } : { columns: paneCount, rows: 1 };
}

/** Moves the divider after track `index - 1` by `delta` (a share of the
 *  whole), clamped so neither neighbouring track drops below the minimum.
 *  Tracks are shares that sum to 1. */
export function moveDivider(tracks: number[], index: number, delta: number): number[] {
  const before = tracks[index - 1];
  const after = tracks[index];
  if (before === undefined || after === undefined) return tracks;
  const clamped = Math.min(Math.max(delta, MIN_PANE_FRACTION - before), after - MIN_PANE_FRACTION);
  return tracks.map((share, i) => (i === index - 1 ? before + clamped : i === index ? after - clamped : share));
}

export function evenTracks(count: number): number[] {
  return Array.from({ length: count }, () => 1 / count);
}

/** Where each divider sits, as a share of the whole from the start edge. */
export function dividerOffsets(tracks: number[]): number[] {
  return tracks.slice(0, -1).map((_, i) => tracks.slice(0, i + 1).reduce((sum, share) => sum + share, 0));
}
