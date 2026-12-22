import { useEffect, useRef, type RefObject } from 'react';
import { isWheelMouseNotch } from '../editor/extensions/smoothWheelPlugin';

// Same feel as the editor's own smoothWheelPlugin (see its comment for the
// rationale) — kept in sync by eye rather than a shared constant, since the
// two aren't expected to drift.
const EASE_FACTOR = 0.18;
const SNAP_THRESHOLD_PX = 0.5;
const DEFAULT_LINE_HEIGHT_PX = 16;

/**
 * Smooths mouse-wheel scrolling on a plain scrollable element — the
 * non-editor counterpart to the editor's createSmoothWheelPlugin, for panes
 * like the Home dashboard that scroll a native `overflow-y-auto` div rather
 * than a CodeMirror `scrollDOM`. Reuses the same wheel-mouse-notch detection
 * (isWheelMouseNotch) and rAF-lerp approach: trackpad input is left to
 * scroll natively (the OS already smooths it), only a mouse's discrete
 * per-notch jumps get eased toward a target scroll offset.
 *
 * `axis: 'x'` is for a timeline that only scrolls horizontally: Cmd + wheel
 * moves it sideways, and a plain wheel is left to the page around it.
 */
export function useSmoothWheelScroll(ref: RefObject<HTMLElement | null>, cancelOnResize = false, axis: 'x' | 'y' = 'y') {
  const cancelRef = useRef<() => void>(() => {});
  useEffect(() => {
    const scroller = ref.current;
    if (!scroller) return;

    const offsetKey = axis === 'x' ? 'scrollLeft' : 'scrollTop';
    const viewSize = () => (axis === 'x' ? scroller.clientWidth : scroller.clientHeight);
    const contentSize = () => (axis === 'x' ? scroller.scrollWidth : scroller.scrollHeight);

    let target = scroller[offsetKey];
    // Kept here because browsers round scroll offsets: read back, the last small steps would vanish and the glide never end.
    let position = target;
    let rafId: number | null = null;
    let lastTrackpadEventAt = Number.NEGATIVE_INFINITY;

    const deltaToPx = (delta: number, mode: number): number => {
      if (mode === 1) {
        const lineHeight = parseFloat(getComputedStyle(scroller).lineHeight);
        return delta * (Number.isFinite(lineHeight) ? lineHeight : DEFAULT_LINE_HEIGHT_PX);
      }
      if (mode === 2) return delta * viewSize();
      return delta;
    };

    const cancelGlide = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
    };
    cancelRef.current = cancelGlide;

    let width = scroller.clientWidth;
    const resizeObserver = cancelOnResize ? new ResizeObserver(([entry]) => {
      if (entry.contentRect.width !== width) cancelGlide();
      width = entry.contentRect.width;
    }) : null;
    resizeObserver?.observe(scroller);

    const step = () => {
      position += (target - position) * EASE_FACTOR;
      if (Math.abs(target - position) < SNAP_THRESHOLD_PX) {
        scroller[offsetKey] = target;
        rafId = null;
        return;
      }
      scroller[offsetKey] = position;
      rafId = requestAnimationFrame(step);
    };

    const onWheel = (event: WheelEvent) => {
      if (event.defaultPrevented) return; // a scroller inside this one took it
      const isSideways = axis === 'x' && event.metaKey && !event.ctrlKey;
      if (axis === 'x' && !isSideways && event.deltaX === 0) return;
      // Ctrl/Cmd+wheel is zoom (pinch reports as ctrl+wheel too), not scroll. Stop any glide too:
      // its target is a pre-zoom scrollTop, so it would drag the zoomed view toward the wrong spot.
      if (!isSideways && (event.ctrlKey || event.metaKey)) {
        cancelGlide();
        return;
      }
      if (event.deltaX !== 0) {
        cancelGlide(); // a sideways swipe takes over from a glide still in flight
        return;
      }
      if (event.deltaY === 0) return;
      if (!isWheelMouseNotch(event, event.timeStamp - lastTrackpadEventAt)) {
        lastTrackpadEventAt = event.timeStamp;
        cancelGlide();
        return;
      }

      const max = contentSize() - viewSize();
      const from = rafId === null ? scroller[offsetKey] : target;
      const next = Math.min(max, Math.max(0, from + deltaToPx(event.deltaY, event.deltaMode)));
      if (isSideways) event.preventDefault(); // even at an end, or the page would lurch
      // Already at that end: leave the event to a scroller around this one.
      if (rafId === null && Math.abs(next - from) < 1) return;
      event.preventDefault();
      target = next;

      if (rafId === null) {
        position = from;
        rafId = requestAnimationFrame(step);
      }
    };

    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      scroller.removeEventListener('wheel', onWheel);
      resizeObserver?.disconnect();
      cancelGlide();
      cancelRef.current = () => {};
    };
  }, [ref, cancelOnResize, axis]);
  return cancelRef;
}
