/**
 * Keeps panel and window resizing cheap. Two costs dominate a resize frame:
 *
 * 1. Writing an inherited CSS variable on <html> restyles every element in the app. So a drag
 *    writes `--live-width` (registered as non-inherited, global.css) only on the elements bound
 *    to that width, and the shared variable on <html> is written once, when the drag ends.
 * 2. Rewrapping text nobody can see. `data-resizing` on <html> lets global.css skip layout of
 *    off-screen chat messages until the resize is over.
 */

export type PanelWidthVar = '--width-sidebar-left' | '--width-sidebar-right' | '--width-agent-rail' | '--width-settings-nav';

const LIVE_WIDTH_VAR = '--live-width';
/** Window resizes have no end event; this long without one counts as the end. */
const WINDOW_RESIZE_SETTLE_MS = 150;

/** CSS value for a panel's width. The element using it also needs `data-live-width={cssVar}`. */
export function liveWidth(cssVar: PanelWidthVar): string {
  return `var(${LIVE_WIDTH_VAR}, var(${cssVar}))`;
}

function setResizing(isResizing: boolean): void {
  document.documentElement.toggleAttribute('data-resizing', isResizing);
}

export interface LiveWidthDrag {
  set: (widthPx: number) => void;
  /** Hands the final width over to the shared variable. */
  end: (widthPx: number) => void;
}

export function startLiveWidthDrag(cssVar: PanelWidthVar): LiveWidthDrag {
  const elements = Array.from(document.querySelectorAll<HTMLElement>(`[data-live-width="${cssVar}"]`));
  setResizing(true);
  return {
    set: (widthPx) => {
      for (const element of elements) element.style.setProperty(LIVE_WIDTH_VAR, `${widthPx}px`);
    },
    end: (widthPx) => {
      document.documentElement.style.setProperty(cssVar, `${widthPx}px`);
      for (const element of elements) element.style.removeProperty(LIVE_WIDTH_VAR);
      setResizing(false);
    },
  };
}

/** Call once at startup. */
export function trackWindowResize(): void {
  let settleTimer: number | undefined;
  window.addEventListener('resize', () => {
    window.clearTimeout(settleTimer);
    setResizing(true);
    settleTimer = window.setTimeout(() => setResizing(false), WINDOW_RESIZE_SETTLE_MS);
  });
}
