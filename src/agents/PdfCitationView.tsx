// A PDF citation's popup body, Preview.app-like: a page strip on the left, pages scrolling smoothly
// on the right, Cmd+scroll / pinch to zoom (tuned like the main viewer, PdfViewer.tsx).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { useSmoothWheelScroll } from '../layout/useSmoothWheelScroll';
import { loadPdfDocument } from '../pdf/loadPdfDocument';
import { RENDER_SETTLE_MS } from '../pdf/PdfPage';
import { PdfThumbnails, THUMB_COLUMN_WIDTH_PX } from '../pdf/PdfThumbnails';
import {
  MAX_WHEEL_DELTA, MAX_ZOOM, MIN_ZOOM, WHEEL_STREAM_GAP_MS,
  WHEEL_ZOOM_EASE, WHEEL_ZOOM_SENSITIVITY, WHEEL_ZOOM_SNAP,
} from '../pdf/usePageZoom';
import { Message, PREVIEW_SCROLL_ATTR, focusProps, useScrollToFocus } from './CitationFullView';

/** Render a page once it's this close to the visible box. */
const PAGE_RENDER_MARGIN_PX = 600;
const PAGE_GAP_PX = 12;

const clampZoom = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));

interface PdfPageProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  /** Shown width; follows the zoom live. */
  width: number;
  /** Width the bitmap is drawn at: the zoom once it settles, so a zoom in progress stretches the old one. */
  renderWidth: number;
  /** Height over width of the first page: the blank's shape until this page is drawn. */
  ratio: number;
  isFocus: boolean;
}

/** One page, drawn once it nears the visible box, fading in when done. */
function PdfPageCanvas({ doc, pageNumber, width, renderWidth, ratio, isFocus }: PdfPageProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isNear, setIsNear] = useState(false);
  const [isDrawn, setIsDrawn] = useState(false);
  const [ownRatio, setOwnRatio] = useState(ratio);
  const height = width * ownRatio;

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) setIsNear(true); },
      { root: box.closest(`[${PREVIEW_SCROLL_ATTR}]`), rootMargin: `${PAGE_RENDER_MARGIN_PX}px` },
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isNear) return;
    let isCancelled = false;
    let cancelRender: (() => void) | undefined;
    async function render() {
      const page = await doc.getPage(pageNumber);
      const canvas = canvasRef.current;
      if (isCancelled || !canvas) return;
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (renderWidth / natural.width) * window.devicePixelRatio });
      // Draw offscreen, then swap in, so a re-render at a new zoom never flashes blank.
      const next = document.createElement('canvas');
      next.width = Math.ceil(viewport.width);
      next.height = Math.ceil(viewport.height);
      const task = page.render({ canvas: next, viewport });
      cancelRender = () => task.cancel();
      await task.promise;
      if (isCancelled) return;
      canvas.width = next.width;
      canvas.height = next.height;
      canvas.getContext('2d')?.drawImage(next, 0, 0);
      setOwnRatio(natural.height / natural.width);
      setIsDrawn(true);
    }
    render().catch((error: unknown) => {
      if (isCancelled || (error instanceof Error && error.name === 'RenderingCancelledException')) return;
      console.error(`[agents] citation preview: PDF page ${pageNumber}`, error);
    });
    return () => {
      isCancelled = true;
      cancelRender?.();
    };
  }, [doc, pageNumber, renderWidth, isNear]);

  return (
    <div
      ref={boxRef}
      data-page={pageNumber}
      {...(isFocus ? focusProps : {})}
      className={`shrink-0 scroll-mt-3 bg-white shadow-[0_1px_4px_rgba(0,0,0,0.35)] ${isFocus ? 'ring-2 ring-[var(--accent-link)]' : ''}`}
      style={{ width, height }}
    >
      <canvas
        ref={canvasRef}
        className="block transition-opacity duration-200 ease-out"
        style={{ width, height, opacity: isDrawn ? 1 : 0 }}
      />
    </div>
  );
}

/** The page whose box crosses a third of the way down the scroller. */
function pageAt(scroller: HTMLElement): number {
  const line = scroller.scrollTop + scroller.clientHeight / 3;
  let current = 1;
  for (const page of scroller.querySelectorAll<HTMLElement>('[data-page]')) {
    if (page.offsetTop > line) break;
    current = Number(page.dataset.page);
  }
  return current;
}

/** A spot on a page (fractions of its box) held under the same scroller point across a zoom. */
interface ZoomAnchor {
  x: number;
  y: number;
  page: Element;
  fx: number;
  fy: number;
}

/** Cmd+scroll (eased, like the main viewer) and pinch zoom on `scroller`, anchored at the cursor. */
function usePinchZoom(scroller: HTMLDivElement | null): number {
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const anchorRef = useRef<ZoomAnchor | null>(null);

  const setZoomAt = (next: number, clientX: number, clientY: number) => {
    const clamped = clampZoom(next);
    if (!scroller || clamped === zoomRef.current) return;
    const page = document.elementFromPoint(clientX, clientY)?.closest('[data-page]');
    if (page && !anchorRef.current) {
      const pane = scroller.getBoundingClientRect();
      const box = page.getBoundingClientRect();
      anchorRef.current = { x: clientX - pane.left, y: clientY - pane.top, page, fx: (clientX - box.left) / box.width, fy: (clientY - box.top) / box.height };
    }
    zoomRef.current = clamped;
    setZoom(clamped);
  };
  const setZoomAtRef = useRef(setZoomAt);
  setZoomAtRef.current = setZoomAt;

  // Keep the anchored spot under the cursor once the new size is laid out.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (!scroller || !anchor) return;
    const pane = scroller.getBoundingClientRect();
    const box = anchor.page.getBoundingClientRect();
    scroller.scrollTop += box.top + anchor.fy * box.height - (pane.top + anchor.y);
    scroller.scrollLeft += box.left + anchor.fx * box.width - (pane.left + anchor.x);
  }, [zoom, scroller]);

  useEffect(() => {
    if (!scroller) return;
    let frame = 0;
    let lastWheelAt = Number.NEGATIVE_INFINITY;
    let isZoomStream = false;
    let wheelTarget: number | null = null;
    let wheelX = 0;
    let wheelY = 0;
    let gestureStartZoom: number | null = null;
    const step = () => {
      if (wheelTarget === null) return;
      const current = zoomRef.current;
      const isDone = Math.abs(Math.log(wheelTarget / current)) < WHEEL_ZOOM_SNAP;
      setZoomAtRef.current(isDone ? wheelTarget : current * (wheelTarget / current) ** WHEEL_ZOOM_EASE, wheelX, wheelY);
      if (isDone) wheelTarget = null;
      else frame = requestAnimationFrame(step);
    };
    const onWheel = (event: WheelEvent) => {
      // Zoom vs scroll is latched per stream, so Cmd pressed mid-momentum doesn't turn a scroll into a zoom.
      if (event.timeStamp - lastWheelAt > WHEEL_STREAM_GAP_MS) isZoomStream = event.ctrlKey || event.metaKey;
      lastWheelAt = event.timeStamp;
      if (!isZoomStream) return;
      event.preventDefault();
      if (gestureStartZoom !== null) return;
      const delta = Math.max(-MAX_WHEEL_DELTA, Math.min(MAX_WHEEL_DELTA, event.deltaY));
      wheelTarget = clampZoom((wheelTarget ?? zoomRef.current) * Math.exp(-delta * WHEEL_ZOOM_SENSITIVITY));
      wheelX = event.clientX;
      wheelY = event.clientY;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(step);
    };
    // WebKit (Tauri on macOS) reports a trackpad pinch as gesture events.
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      cancelAnimationFrame(frame);
      wheelTarget = null;
      gestureStartZoom = zoomRef.current;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const gesture = event as Event & { scale: number; clientX: number; clientY: number };
      if (gestureStartZoom !== null) setZoomAtRef.current(gestureStartZoom * gesture.scale, gesture.clientX, gesture.clientY);
    };
    const onGestureEnd = (event: Event) => {
      event.preventDefault();
      gestureStartZoom = null;
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    scroller.addEventListener('gesturestart', onGestureStart);
    scroller.addEventListener('gesturechange', onGestureChange);
    scroller.addEventListener('gestureend', onGestureEnd);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('gesturestart', onGestureStart);
      scroller.removeEventListener('gesturechange', onGestureChange);
      scroller.removeEventListener('gestureend', onGestureEnd);
    };
  }, [scroller]);

  return zoom;
}

/** The value, once it has stopped changing for `delayMs`. */
function useSettled<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

interface PdfReaderProps {
  doc: PDFDocumentProxy;
  /** The first page's size, at scale 1. */
  baseSize: { width: number; height: number };
  focusPage: number | null;
  width: number;
}

/** Mounted once the PDF has loaded, so the scroller exists when the wheel hooks attach. */
function PdfReader({ doc, baseSize, focusPage, width }: PdfReaderProps) {
  const [currentPage, setCurrentPage] = useState(focusPage ?? 1);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  useSmoothWheelScroll(scrollerRef);
  const zoom = usePinchZoom(scroller);
  const settledZoom = useSettled(zoom, RENDER_SETTLE_MS);
  const pagesRef = useScrollToFocus<HTMLDivElement>(true);

  const goTo = (page: number) => {
    const target = scroller?.querySelector<HTMLElement>(`[data-page="${page}"]`);
    if (!scroller || !target) return;
    setCurrentPage(page);
    scroller.scrollTo({ top: target.offsetTop - PAGE_GAP_PX, behavior: 'smooth' });
  };

  const fitWidth = width - THUMB_COLUMN_WIDTH_PX - 2 * PAGE_GAP_PX;
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="h-full shrink-0 border-r border-border-subtle bg-bg-packet">
        <PdfThumbnails doc={doc} baseSize={baseSize} currentPage={currentPage} matchCounts={[]} isInverted={false} invertFilter="" onSelect={goTo} />
      </div>
      <div
        ref={(element) => {
          scrollerRef.current = element;
          setScroller(element);
        }}
        {...{ [PREVIEW_SCROLL_ATTR]: '' }}
        onScroll={(event) => setCurrentPage(pageAt(event.currentTarget))}
        className="thin-scrollbar min-h-0 min-w-0 flex-1 overflow-auto"
      >
        {/* At least as wide as the scroller, so pages centre when narrow and scroll sideways when zoomed past it. */}
        <div ref={pagesRef} className="relative flex w-max min-w-full flex-col items-center" style={{ gap: PAGE_GAP_PX, padding: PAGE_GAP_PX }}>
          {Array.from({ length: doc.numPages }, (_, index) => (
            <PdfPageCanvas
              key={index}
              doc={doc}
              pageNumber={index + 1}
              width={fitWidth * zoom}
              renderWidth={fitWidth * settledZoom}
              ratio={baseSize.height / baseSize.width}
              isFocus={index + 1 === focusPage}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

type PdfLoaded = { state: 'loading' } | { state: 'ready'; doc: PDFDocumentProxy; baseSize: { width: number; height: number } } | { state: 'error' };

export function PdfCitationView({ absolutePath, focusPage, width }: { absolutePath: string; focusPage: number | null; width: number }) {
  const [loaded, setLoaded] = useState<PdfLoaded>({ state: 'loading' });
  useEffect(() => {
    const loading = loadPdfDocument(absolutePath);
    let isCancelled = false;
    loading.promise
      .then(async (doc) => {
        const first = (await doc.getPage(1)).getViewport({ scale: 1 });
        if (!isCancelled) setLoaded({ state: 'ready', doc, baseSize: { width: first.width, height: first.height } });
      })
      .catch((error: unknown) => {
        console.error('[agents] citation preview: PDF', absolutePath, error);
        if (!isCancelled) setLoaded({ state: 'error' });
      });
    return () => {
      isCancelled = true;
      void loading.destroy().catch(() => {});
    };
  }, [absolutePath]);

  if (loaded.state === 'loading') return <Message>Loading…</Message>;
  if (loaded.state === 'error') return <Message>Preview unavailable.</Message>;
  return <PdfReader doc={loaded.doc} baseSize={loaded.baseSize} focusPage={focusPage} width={width} />;
}
