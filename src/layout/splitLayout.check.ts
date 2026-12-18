import { MIN_PANE_FRACTION, dividerOffsets, evenTracks, gridFor, moveDivider } from './splitLayout.ts';

function expect(isOk: boolean, message: string): void {
  if (!isOk) throw new Error(message);
}
const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

expect(gridFor(3).columns === 3 && gridFor(3).rows === 1, 'Three panes sit in one row');
expect(gridFor(4).columns === 2 && gridFor(4).rows === 2, 'Four panes make a 2x2 grid');
const halves = evenTracks(2);
const moved = moveDivider(halves, 1, 0.2);
expect(close(moved[0], 0.7) && close(moved[1], 0.3), 'Dragging the divider shifts share between neighbours');
const clamped = moveDivider(halves, 1, 0.9);
expect(close(clamped[1], MIN_PANE_FRACTION) && close(clamped[0] + clamped[1], 1), 'A pane never shrinks below the minimum');
expect(moveDivider(halves, 5, 0.1) === halves, 'An unknown divider changes nothing');
const offsets = dividerOffsets(evenTracks(3));
expect(offsets.length === 2 && close(offsets[1], 2 / 3), 'Dividers sit at the cumulative track edges');
console.log('split layout checks passed');
