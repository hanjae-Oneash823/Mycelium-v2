/**
 * Lengths of the sidebar tab tree's guide lines (`.tab-tree-branch::before`,
 * global.css). Each line runs from the top of its branch to the tick of the
 * branch's last tab or sub-folder. CSS can't measure that, so this sets it as
 * `--line-end`, and keeps re-measuring every frame while anything in the list
 * animates (a tab sliding in or out, the reorder FLIP), so the line grows and
 * shrinks with the rows instead of jumping when the animation ends.
 */

const CHILD_SELECTOR = ':scope > .tab-card, :scope > [data-folder-group]';
const CLOSING_ATTRIBUTE = 'data-closing';

/** How far the line runs past a tick's top end, so the two overlap instead
 *  of meeting at the tick's antialiased (half-transparent) corner. */
const TICK_JOIN_OVERLAP_PX = 1;

/** Where a child's tick starts (its top end), in px from the branch's top. */
function tickTop(child: HTMLElement, branchTop: number, tick: number): number {
  // A folder's tick sits on its header row; a card's on the card itself.
  const anchor = child.matches('[data-folder-group]') ? (child.firstElementChild as HTMLElement | null) ?? child : child;
  const rect = anchor.getBoundingClientRect();
  return rect.top + rect.height / 2 - tick - branchTop + TICK_JOIN_OVERLAP_PX;
}

/** Smoothstep, so a retracting line eases like the rows around it. */
function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

/** How far along a closing child's own animation is, 0–1. */
function closeProgress(child: HTMLElement): number {
  // The collapse itself, not the card's colour transitions.
  const collapse = child.getAnimations().find((animation) => !(animation instanceof CSSTransition) && !(animation instanceof CSSAnimation));
  const timing = collapse?.effect?.getComputedTiming();
  return Math.min(1, Math.max(0, Number(timing?.progress ?? 1)));
}

function lineEnd(branch: HTMLElement): number {
  const children = Array.from(branch.querySelectorAll<HTMLElement>(CHILD_SELECTOR));
  const live = children.filter((child) => !child.hasAttribute(CLOSING_ATTRIBUTE));
  const lastLive = live[live.length - 1];
  const last = children[children.length - 1];
  if (!last) return 0;

  const branchTop = branch.getBoundingClientRect().top;
  const tick = (parseFloat(branch.style.getPropertyValue('--tree-indent')) || 0) + 1;
  const target = lastLive ? tickTop(lastLive, branchTop, tick) : 0;
  if (last === lastLive) return Math.max(0, target);

  // The last child is closing: retract from its tick to the new last one
  // over the course of its own close animation.
  const from = tickTop(last, branchTop, tick);
  return Math.max(0, from + (target - from) * ease(closeProgress(last)));
}

/** Where the focused card's tick meets the line (0 = no focused card here),
 *  so the line is colored from the top down to it. */
function activeEnd(branch: HTMLElement): number {
  const active = branch.querySelector<HTMLElement>(':scope > .tab-card[data-active]');
  if (!active) return 0;
  const tick = (parseFloat(branch.style.getPropertyValue('--tree-indent')) || 0) + 1;
  return Math.max(0, tickTop(active, branch.getBoundingClientRect().top, tick));
}

export function syncTreeLines(container: HTMLElement): void {
  for (const branch of container.querySelectorAll<HTMLElement>('.tab-tree-branch')) {
    branch.style.setProperty('--line-end', `${lineEnd(branch)}px`);
    branch.style.setProperty('--active-end', `${activeEnd(branch)}px`);
  }
}

/** Finite animations only: the active card's idle glow drift loops forever. */
function isAnimating(container: HTMLElement): boolean {
  return container
    .getAnimations({ subtree: true })
    .some((animation) => animation.effect?.getComputedTiming().endTime !== Infinity && (animation.playState === 'running' || animation.pending));
}

const following = new WeakSet<HTMLElement>();

/** Syncs now, then every frame until the list's animations have settled. */
export function followTreeLines(container: HTMLElement): void {
  syncTreeLines(container);
  if (following.has(container)) return;
  following.add(container);
  const step = () => {
    syncTreeLines(container);
    if (isAnimating(container)) requestAnimationFrame(step);
    else following.delete(container);
  };
  requestAnimationFrame(step);
}
