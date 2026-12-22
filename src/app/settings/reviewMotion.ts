import { useLayoutEffect, useRef } from 'react';

const HEIGHT_MS = 320;
const HEIGHT_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const ROW_MS = 280;
const ROW_STAGGER_MS = 40;
const ROW_SLIDE_PX = 28;
const ROW_EASING = 'cubic-bezier(0.4, 0, 1, 1)';

const isReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Glides `outerRef`'s height whenever a render changes the height of `innerRef`, its only child. */
export function useHeightGlide() {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const settled = useRef<number | null>(null);
  const running = useRef<Animation | null>(null);

  // On every render: what changes the height is up to the content.
  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const to = inner.offsetHeight;
    const before = settled.current;
    if (to === before) return;
    settled.current = to;
    if (before === null || isReducedMotion()) return;
    // Mid-glide, carry on from where it is.
    const from = running.current ? outer.offsetHeight : before;
    running.current?.cancel();
    const glide = outer.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: HEIGHT_MS, easing: HEIGHT_EASING });
    running.current = glide;
    outer.style.overflow = 'hidden';
    glide.onfinish = () => {
      running.current = null;
      outer.style.overflow = ''; // focus rings may stick out again
    };
  });

  return { outerRef, innerRef };
}

/** Slides the rows of `paths` out of `list` one after another. Rows scrolled out of sight are skipped. */
export async function slideRowsOut(list: HTMLElement | null, paths: ReadonlySet<string>): Promise<void> {
  if (!list || isReducedMotion()) return;
  const view = list.getBoundingClientRect();
  const rows = [...list.querySelectorAll<HTMLElement>('[data-path]')].filter((row) => {
    const { top, bottom } = row.getBoundingClientRect();
    return bottom > view.top && top < view.bottom && paths.has(row.dataset.path ?? '');
  });
  const exits = rows.map((row, index) =>
    row.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(-${ROW_SLIDE_PX}px)`, opacity: 0 }], {
      duration: ROW_MS,
      delay: index * ROW_STAGGER_MS,
      easing: ROW_EASING,
      fill: 'forwards',
    }).finished,
  );
  // The timer covers a hidden window, where animations stand still.
  const longest = new Promise((resolve) => window.setTimeout(resolve, ROW_MS + rows.length * ROW_STAGGER_MS + 100));
  await Promise.race([Promise.allSettled(exits), longest]);
}
