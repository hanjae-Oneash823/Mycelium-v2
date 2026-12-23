// Smooth zoom for a scroller of `[data-page]` boxes: eased buttons and wheel, trackpad pinch, and the
// point under the cursor held still. Shared by the PDF viewer and the PDF export preview.
import { useEffect, useRef, useState } from 'react';
import { useStableEvent } from '../ui/useStableEvent';
import { RENDER_SETTLE_MS } from './PdfPage';

export const ZOOM_STEP = 1.2;
/** Wheel/pinch delta → zoom factor exponent; deltas are clamped so a mouse notch isn't a leap. */
export const MAX_WHEEL_DELTA = 40;
/** A full-size wheel notch (delta ≥ MAX_WHEEL_DELTA) zooms exactly one toolbar step. */
export const WHEEL_ZOOM_SENSITIVITY = Math.log(ZOOM_STEP) / MAX_WHEEL_DELTA;
/** Each frame, wheel zoom covers this share of the way (in log space) to its target, so notches glide instead of jumping. */
export const WHEEL_ZOOM_EASE = 0.25;
/** Close enough to the wheel target (as a log ratio) to snap and stop. */
export const WHEEL_ZOOM_SNAP = 0.002;
/** Button zooms animate over this long. */
const ZOOM_ANIMATION_MS = 180;
export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 4;
/** Wheel events closer together than this are one stream (incl. trackpad momentum); zoom vs scroll is decided at its start. */
export const WHEEL_STREAM_GAP_MS = 200;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

/** Spot on a page (fractions of its box) kept under the same pane point (`x`, `y`) across a zoom.
 *  Page-relative because page gaps and centering margins don't scale with zoom. */
interface ZoomAnchor {
  x: number;
  y: number;
  page: string;
  fx: number;
  fy: number;
}

/** The page box containing (or, in a gap, closest to) a client point. */
function nearestPage(scroller: HTMLElement, clientX: number, clientY: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestDistance = Infinity;
  for (const slot of scroller.querySelectorAll<HTMLElement>('[data-page]')) {
    const box = slot.getBoundingClientRect();
    const dx = Math.max(box.left - clientX, 0, clientX - box.right);
    const dy = Math.max(box.top - clientY, 0, clientY - box.bottom);
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      best = slot;
      bestDistance = distance;
    }
  }
  return best;
}

interface PageZoomOptions {
  scroller: HTMLElement | null;
  initialZoom?: number;
  onZoom?: (zoom: number) => void;
}

/** The caller sizes its pages by `zoom`, then calls `restoreAnchor` in the layout effect of that change. */
export function usePageZoom({ scroller, initialZoom = 1, onZoom }: PageZoomOptions) {
  const [zoom, setZoom] = useState(initialZoom);
  const zoomRef = useRef(zoom);
  const anchorRef = useRef<ZoomAnchor | null>(null);
  const frameRef = useRef(0);
  /** Where wheel zoom is easing to. */
  const wheelTargetRef = useRef<number | null>(null);

  function apply(next: number) {
    zoomRef.current = next;
    onZoom?.(next);
    setZoom(next);
  }

  function stopAnimation() {
    cancelAnimationFrame(frameRef.current);
    wheelTargetRef.current = null;
  }

  /** Sets zoom, anchored at a client point (default: the pane's center). */
  const setZoomAt = useStableEvent((next: number, clientX?: number, clientY?: number) => {
    const clamped = clampZoom(next);
    if (clamped === zoomRef.current) return;
    if (scroller && !anchorRef.current) {
      const rect = scroller.getBoundingClientRect();
      const px = clientX ?? rect.left + rect.width / 2;
      const py = clientY ?? rect.top + rect.height / 2;
      const page = nearestPage(scroller, px, py);
      if (page) {
        const box = page.getBoundingClientRect();
        anchorRef.current = {
          x: px - rect.left,
          y: py - rect.top,
          page: page.dataset.page ?? '',
          fx: (px - box.left) / box.width,
          fy: (py - box.top) / box.height,
        };
      }
    }
    apply(clamped);
  });

  /** Sets zoom at once, with no anchor and no limits. */
  function jumpZoomTo(next: number) {
    stopAnimation();
    apply(next);
  }

  /** Eases from the current zoom to `target` (toolbar buttons), then runs `onDone`. */
  function animateZoomTo(target: number, onDone?: () => void) {
    stopAnimation();
    const from = zoomRef.current;
    const to = clampZoom(target);
    const start = performance.now();
    function step(now: number) {
      const t = Math.min(1, (now - start) / ZOOM_ANIMATION_MS);
      const eased = 1 - (1 - t) ** 3;
      setZoomAt(from * (to / from) ** eased);
      if (t < 1) frameRef.current = requestAnimationFrame(step);
      else onDone?.();
    }
    frameRef.current = requestAnimationFrame(step);
  }

  /** Scrolls the anchored point back to where it was. False if no zoom was waiting for it. */
  function restoreAnchor(): boolean {
    const anchor = anchorRef.current;
    anchorRef.current = null;
    const page = anchor && scroller?.querySelector<HTMLElement>(`[data-page="${anchor.page}"]`);
    if (!scroller || !anchor || !page) return false;
    const pane = scroller.getBoundingClientRect();
    const box = page.getBoundingClientRect();
    scroller.scrollTop += box.top + anchor.fy * box.height - (pane.top + anchor.y);
    scroller.scrollLeft += box.left + anchor.fx * box.width - (pane.left + anchor.x);
    return true;
  }

  // Pinch / Cmd+scroll zoom continuously; a plain wheel scrolls. Non-passive so it can preventDefault.
  // WebKit (Tauri on macOS) reports trackpad pinch as gesture events, other engines as ctrl+wheel.
  useEffect(() => {
    if (!scroller) return;
    let gestureStartZoom: number | null = null;
    let lastWheelAt = Number.NEGATIVE_INFINITY;
    let isZoomStream = false;
    let wheelX = 0;
    let wheelY = 0;
    function stepWheelZoom() {
      const target = wheelTargetRef.current;
      if (target === null) return;
      const current = zoomRef.current;
      const isDone = Math.abs(Math.log(target / current)) < WHEEL_ZOOM_SNAP;
      setZoomAt(isDone ? target : current * (target / current) ** WHEEL_ZOOM_EASE, wheelX, wheelY);
      if (isDone) wheelTargetRef.current = null;
      else frameRef.current = requestAnimationFrame(stepWheelZoom);
    }
    function handleWheel(event: WheelEvent) {
      // Latch zoom vs scroll per stream, so pressing Cmd (e.g. Cmd+Tab) during momentum doesn't turn it into a zoom.
      if (event.timeStamp - lastWheelAt > WHEEL_STREAM_GAP_MS) isZoomStream = event.ctrlKey || event.metaKey;
      lastWheelAt = event.timeStamp;
      if (!isZoomStream) return;
      event.preventDefault();
      if (gestureStartZoom !== null) return;
      const delta = Math.max(-MAX_WHEEL_DELTA, Math.min(MAX_WHEEL_DELTA, event.deltaY));
      wheelTargetRef.current = clampZoom((wheelTargetRef.current ?? zoomRef.current) * Math.exp(-delta * WHEEL_ZOOM_SENSITIVITY));
      wheelX = event.clientX;
      wheelY = event.clientY;
      cancelAnimationFrame(frameRef.current);
      frameRef.current = requestAnimationFrame(stepWheelZoom);
    }
    function handleGestureStart(event: Event) {
      event.preventDefault();
      stopAnimation();
      gestureStartZoom = zoomRef.current;
    }
    function handleGestureChange(event: Event) {
      event.preventDefault();
      const gesture = event as Event & { scale: number; clientX: number; clientY: number };
      if (gestureStartZoom !== null) setZoomAt(gestureStartZoom * gesture.scale, gesture.clientX, gesture.clientY);
    }
    function handleGestureEnd(event: Event) {
      event.preventDefault();
      gestureStartZoom = null;
    }
    scroller.addEventListener('wheel', handleWheel, { passive: false });
    scroller.addEventListener('gesturestart', handleGestureStart);
    scroller.addEventListener('gesturechange', handleGestureChange);
    scroller.addEventListener('gestureend', handleGestureEnd);
    return () => {
      stopAnimation();
      scroller.removeEventListener('wheel', handleWheel);
      scroller.removeEventListener('gesturestart', handleGestureStart);
      scroller.removeEventListener('gesturechange', handleGestureChange);
      scroller.removeEventListener('gestureend', handleGestureEnd);
    };
  }, [scroller, setZoomAt]);

  return { zoom, zoomRef, jumpZoomTo, animateZoomTo, restoreAnchor };
}

/** `scale` once it stops changing, so bitmaps stretch during a zoom and redraw after. The first layout doesn't wait. */
export function useSettledScale(scale: number): number {
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(scale), RENDER_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [scale]);
  return settled || scale;
}
