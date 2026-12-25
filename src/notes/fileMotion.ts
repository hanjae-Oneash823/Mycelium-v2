import { useLayoutEffect, useRef } from 'react';
import { animate } from 'framer-motion';

/** The one spring behind the Files panel's motion (folder slide, tree accordion,
 *  row glide, path bar): no bounce, settled in about 200 ms. */
export const FILE_SPRING = { type: 'spring', stiffness: 1089, damping: 66 } as const;

/** Longest distance a row glides; one moving further starts this far away. */
const MAX_GLIDE_PX = 320;

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface RowGlideOptions {
  /** The element holding the current rows, each marked `data-row-key`. */
  getContainer: () => HTMLElement | null;
  /** Changes identity when files are added, renamed, moved or deleted. */
  version: unknown;
  /** Changes when a different set of rows is shown for another reason (another
   *  folder, a toggle): positions are recorded again, but nothing glides. */
  view: string;
  /** Every row's resting y, for a list that doesn't mount them all. Measured
   *  from the mounted rows when omitted. */
  getPositions?: () => Map<string, number>;
}

function measureRows(container: HTMLElement): Map<string, number> {
  // offsetTop ignores transforms, so a glide or slide in progress doesn't skew it.
  return new Map(
    Array.from(container.querySelectorAll<HTMLElement>('[data-row-key]'), (row) => [row.dataset.rowKey ?? '', row.offsetTop]),
  );
}

/** Slides rows from their old places to their new ones when the file list
 *  changes, and fades new rows in. */
export function useRowGlide({ getContainer, version, view, getPositions }: RowGlideOptions): void {
  const previousRef = useRef<{ version: unknown; view: string; positions: Map<string, number> } | null>(null);

  useLayoutEffect(() => {
    const container = getContainer();
    if (!container) return;
    const previous = previousRef.current;
    const positions = getPositions?.() ?? measureRows(container);
    previousRef.current = { version, view, positions };
    if (!previous || previous.view !== view || previous.version === version) return;
    if (previous.positions.size === 0 || prefersReducedMotion()) return;

    container.querySelectorAll<HTMLElement>('[data-row-key]').forEach((row) => {
      const key = row.dataset.rowKey ?? '';
      const before = previous.positions.get(key);
      const after = positions.get(key);
      if (after === undefined) return;
      // Each start is also set by hand: `animate` writes its first value a frame late.
      if (before === undefined) {
        row.style.opacity = '0';
        animate(row, { opacity: [0, 1] }, FILE_SPRING);
        return;
      }
      if (before === after) return;
      // Still gliding from an earlier change: carry on from where it is now.
      const offset = new DOMMatrix(getComputedStyle(row).transform).m42;
      const from = Math.max(-MAX_GLIDE_PX, Math.min(MAX_GLIDE_PX, before - after + offset));
      row.style.transform = `translateY(${from}px)`;
      animate(row, { y: [from, 0] }, FILE_SPRING);
    });
    // The getters are read fresh on each run; only a data or view change should trigger one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, view]);
}
