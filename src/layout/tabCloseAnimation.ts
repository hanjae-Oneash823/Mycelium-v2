const CLOSE_MS = 320;
const SLIDE_PX = 28;
const SLIDE_SCALE = 0.95;
/** Fraction of the animation spent sliding/fading out; the rest collapses the
 *  element's height so what's below glides up into the gap. */
const SLIDE_END_OFFSET = 0.4;
/** Accelerates away, like something being flicked off the list. */
const SLIDE_EASING = 'cubic-bezier(0.4, 0, 1, 1)';
const COLLAPSE_EASING = 'cubic-bezier(0.65, 0, 0.35, 1)';
/** Set on the card for the duration — guards against a second click while it
 *  is leaving, and lets CSS (`.tab-card[data-closing]`) keep the red close
 *  tint on after the pointer-hover state is gone. */
const CLOSING_ATTRIBUTE = 'data-closing';

/**
 * Slides an element left and fades it, then collapses its height (padding,
 * border and its parent's row gap included, so there's no jump when it's
 * removed). The animation holds its final collapsed frame (`fill: forwards`)
 * until it's cancelled or React unmounts the element, so it can't flash back
 * before its removal lands. Returns the running animation — `cancel()` it to
 * restore the element (and clear the `overflow` this sets). Clips vertically
 * only, so the tab tree's ticks (drawn left of the card) stay visible.
 */
export function collapseOut(element: HTMLElement): Animation {
  const height = element.getBoundingClientRect().height;
  const computed = getComputedStyle(element);
  const parent = element.parentElement;
  const rowGap = parent ? parseFloat(getComputedStyle(parent).rowGap) || 0 : 0;
  element.style.overflowY = 'clip';

  const full = {
    height: `${height}px`,
    paddingTop: computed.paddingTop,
    paddingBottom: computed.paddingBottom,
    borderTopWidth: computed.borderTopWidth,
    borderBottomWidth: computed.borderBottomWidth,
    marginBottom: '0px',
  };
  const gone = { opacity: 0, transform: `translateX(-${SLIDE_PX}px) scale(${SLIDE_SCALE})` };

  return element.animate(
    [
      { ...full, opacity: 1, transform: 'translateX(0) scale(1)', easing: SLIDE_EASING },
      { ...full, ...gone, offset: SLIDE_END_OFFSET, easing: COLLAPSE_EASING },
      {
        ...gone,
        height: '0px',
        paddingTop: '0px',
        paddingBottom: '0px',
        borderTopWidth: '0px',
        borderBottomWidth: '0px',
        marginBottom: `${-rowGap}px`,
      },
    ],
    { duration: CLOSE_MS, fill: 'forwards' },
  );
}

/** What should leave with `card`: the card alone, or — when it's the last tab
 *  in its folder group — that whole group (name header included), since the
 *  header disappears the instant its last tab is removed. Walks outward while
 *  each enclosing group would be left with no tab at all, so a chain of
 *  single-child folders collapses as one block from the outermost. */
function findExitTarget(card: HTMLElement): HTMLElement {
  let target = card;
  for (;;) {
    const group = target.parentElement?.closest<HTMLElement>('[data-folder-group]');
    if (!group || group.querySelectorAll('[data-tab-id]').length !== 1) return target;
    target = group;
  }
}

/**
 * Animates a sidebar tab card out — together with its folder name row when
 * it's the last tab in that folder — and calls `onDone` when it has fully
 * gone. The caller removes the tab from state in `onDone`. Under
 * `prefers-reduced-motion`, calls `onDone` immediately.
 */
export function animateTabClose(card: HTMLElement, onDone: () => void): void {
  if (card.hasAttribute(CLOSING_ATTRIBUTE)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    onDone();
    return;
  }

  card.setAttribute(CLOSING_ATTRIBUTE, '');
  collapseOut(findExitTarget(card)).onfinish = onDone;
}

/** Gap between one tab starting to leave and the next — long enough that
 *  each reads as its own step, shrunk for long lists so the whole thing
 *  stays under CLOSE_ALL_MAX_TOTAL_MS. */
const CLOSE_ALL_STEP_MS = 120;
const CLOSE_ALL_MAX_TOTAL_MS = 900;

/**
 * Animates every closable tab out in steps — top-level folder groups (name
 * header and all tabs inside) and ungrouped tab cards, bottom to top so
 * nothing still waiting shifts as the ones below it collapse — and resolves
 * when the last has gone. The caller closes the tabs after it resolves. The
 * Resolves immediately under
 * `prefers-reduced-motion` or when nothing is showing.
 */
export function animateCloseAll(container: ParentNode = document): Promise<void> {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();

  const targets = Array.from(container.querySelectorAll<HTMLElement>('[data-folder-group], [data-tab-id]')).filter(
    (element) =>
      !element.hasAttribute(CLOSING_ATTRIBUTE) &&
      !element.parentElement?.closest('[data-folder-group]'),
  );

  const stepMs = Math.min(CLOSE_ALL_STEP_MS, CLOSE_ALL_MAX_TOTAL_MS / Math.max(targets.length, 1));
  const finished = targets.reverse().map((element, index) => {
    element.setAttribute(CLOSING_ATTRIBUTE, '');
    const animation = collapseOut(element);
    animation.effect?.updateTiming({ delay: index * stepMs });
    return animation.finished.then(
      () => undefined,
      () => undefined,
    );
  });
  return Promise.all(finished).then(() => undefined);
}

const OPEN_MS = 300;
const OPEN_SLIDE_PX = 12;
/** Most new tabs at once that still animate in; more (a workspace switch, a
 *  restored session) just appear. */
const MAX_ANIMATED_NEW_TABS = 2;

/** What enters with a new `card`: the card alone, or the outermost folder
 *  group whose tabs are all new (a group created for it, header included). */
function findEnterTarget(card: HTMLElement, isNew: (element: HTMLElement) => boolean): HTMLElement {
  let target = card;
  for (;;) {
    const group = target.parentElement?.closest<HTMLElement>('[data-folder-group]');
    if (!group || !Array.from(group.querySelectorAll<HTMLElement>('[data-tab-id]')).every(isNew)) return target;
    target = group;
  }
}

/** The reverse of `collapseOut`: grows the element's height from nothing,
 *  then slides it in from the left and fades it up. */
function expandIn(element: HTMLElement): Animation {
  const height = element.getBoundingClientRect().height;
  const computed = getComputedStyle(element);
  const parent = element.parentElement;
  const rowGap = parent ? parseFloat(getComputedStyle(parent).rowGap) || 0 : 0;
  element.style.overflowY = 'clip';

  const hidden = { opacity: 0, transform: `translateX(-${OPEN_SLIDE_PX}px)` };
  const full = {
    height: `${height}px`,
    paddingTop: computed.paddingTop,
    paddingBottom: computed.paddingBottom,
    borderTopWidth: computed.borderTopWidth,
    borderBottomWidth: computed.borderBottomWidth,
    marginBottom: '0px',
  };
  const animation = element.animate(
    [
      {
        ...hidden,
        height: '0px',
        paddingTop: '0px',
        paddingBottom: '0px',
        borderTopWidth: '0px',
        borderBottomWidth: '0px',
        marginBottom: `${-rowGap}px`,
        easing: COLLAPSE_EASING,
      },
      { ...full, ...hidden, offset: 1 - SLIDE_END_OFFSET, easing: 'cubic-bezier(0, 0, 0.2, 1)' },
      { ...full, opacity: 1, transform: 'translateX(0)' },
    ],
    { duration: OPEN_MS },
  );
  const clear = () => {
    element.style.overflowY = '';
  };
  animation.onfinish = clear;
  animation.oncancel = clear;
  return animation;
}

/**
 * Animates tabs just added to the sidebar in (with their new folder group,
 * if one was made for them). Call it right after they mount and before
 * anything measures the list: the first frame (zero height) applies at
 * once, so the tabs below don't jump and then slide. Returns whether any
 * animation started. Skipped under `prefers-reduced-motion`.
 */
export function animateTabsEnter(cards: HTMLElement[], isNew: (element: HTMLElement) => boolean): boolean {
  if (cards.length === 0 || cards.length > MAX_ANIMATED_NEW_TABS) return false;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  new Set(cards.map((card) => findEnterTarget(card, isNew))).forEach(expandIn);
  return true;
}
