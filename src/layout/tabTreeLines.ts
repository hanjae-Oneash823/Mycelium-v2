/**
 * Lengths of the sidebar tab tree's guide lines (`.tab-tree-branch`,
 * global.css). Each line runs from the top of its branch to the middle of the
 * branch's last tab or sub-folder, where it turns in. CSS can't measure that,
 * so this sets it as `--line-end`, and keeps re-measuring every frame while
 * anything in the list animates (a tab sliding in or out, the reorder FLIP), so
 * the line grows and shrinks with the rows instead of jumping when the
 * animation ends.
 */

const CHILD_SELECTOR = ':scope > .tab-card, :scope > [data-folder-group]';
const CLOSING_ATTRIBUTE = 'data-closing';
/** Marks the children a line itself turns into (the last one, and the one on the way to the focused tab): they need no branch of their own. */
const TURN_ATTRIBUTE = 'data-line-turn';
const ACTIVE_CARD_SELECTOR = '.tab-card[data-active]';
const LINE_WIDTH_PX = 1;
const CORNER_RADIUS_PX = 6;

/** How much the whole window is scaled: it starts shrunk behind the splash and grows in (index.html), and lengths
 *  measured then have to hold afterwards. */
function windowScale(): number {
  const root = document.getElementById('root');
  return root?.offsetWidth ? root.getBoundingClientRect().width / root.offsetWidth || 1 : 1;
}

/** Where a line turning in at a child's middle ends, in px from the branch's top. */
function turnAt(child: HTMLElement, branchTop: number, scale: number): number {
  // A folder's branch sits on its header row; a card's on the card itself.
  const anchor = child.matches('[data-folder-group]') ? (child.firstElementChild as HTMLElement | null) ?? child : child;
  const rect = anchor.getBoundingClientRect();
  return Math.max(0, (rect.top + rect.height / 2 - branchTop) / scale + LINE_WIDTH_PX / 2);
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

function syncBranch(branch: HTMLElement, scale: number): void {
  const children = Array.from(branch.querySelectorAll<HTMLElement>(CHILD_SELECTOR));
  const last = children[children.length - 1];
  const lastLive = children.filter((child) => !child.hasAttribute(CLOSING_ATTRIBUTE)).pop();
  // The focused tab, or the sub-folder it sits in: so every parent line on the way down is colored too.
  const active = children.find((child) => child.matches(ACTIVE_CARD_SELECTOR) || child.querySelector(ACTIVE_CARD_SELECTOR));
  const branchTop = branch.getBoundingClientRect().top;

  let lineEnd = lastLive ? turnAt(lastLive, branchTop, scale) : 0;
  if (last && last !== lastLive) {
    // The last child is closing: retract from it to the new last one over the
    // course of its own close animation.
    const from = turnAt(last, branchTop, scale);
    lineEnd = from + (lineEnd - from) * ease(closeProgress(last));
  }

  for (const child of children) child.toggleAttribute(TURN_ATTRIBUTE, child === active || (child === last && child === lastLive));
  const set = (name: string, px: number) => branch.style.setProperty(name, `${px}px`);
  set('--line-end', lineEnd);
  set('--line-width', last ? LINE_WIDTH_PX : 0);
  set('--active-end', active ? turnAt(active, branchTop, scale) : 0);
  set('--active-width', active ? LINE_WIDTH_PX : 0);
  // Square where the grey line carries on below, rounded where it ends there.
  set('--active-radius', active && active === last ? CORNER_RADIUS_PX : 0);
}

export function syncTreeLines(container: HTMLElement): void {
  const scale = windowScale();
  for (const branch of container.querySelectorAll<HTMLElement>('.tab-tree-branch')) syncBranch(branch, scale);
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
