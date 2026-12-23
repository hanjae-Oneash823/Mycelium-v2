import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PageSize } from './pdfGeometry';
import { openExternal, resolveDest, type PageLink } from './pdfNavigation';
import { PdfPage, RENDER_SETTLE_MS } from './PdfPage';
import { useStableEvent } from '../ui/useStableEvent';

/** The cursor and page counter hide after the mouse rests this long. */
const IDLE_MS = 2000;
/** Includes PageUp/PageDown, which is what presentation clickers send. */
const NEXT_KEYS: ReadonlySet<string> = new Set(['ArrowRight', 'ArrowDown', 'PageDown', 'Enter', ' ']);
const PREVIOUS_KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace']);

interface Viewport {
  width: number;
  height: number;
}

function readViewport(): Viewport {
  return { width: window.innerWidth, height: window.innerHeight };
}

/** Puts the window in fullscreen while mounted; one that already was fullscreen stays that way after. */
function useFullscreenWindow() {
  useEffect(() => {
    let isCancelled = false;
    const appWindow = getCurrentWindow();
    async function enter(): Promise<boolean> {
      if (await appWindow.isFullscreen()) return false;
      if (isCancelled) return false;
      await appWindow.setFullscreen(true);
      return true;
    }
    const entering = enter();
    // Not fatal: the slides still fill the window.
    entering.catch((error: unknown) => console.error('[pdf] failed to enter fullscreen', error));
    return () => {
      isCancelled = true;
      entering
        .then((hasEntered) => (hasEntered ? appWindow.setFullscreen(false) : undefined))
        .catch((error: unknown) => console.error('[pdf] failed to leave fullscreen', error));
    };
  }, []);
}

interface SlideProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  viewport: Viewport;
  container: HTMLDivElement;
  isCurrent: boolean;
  isInverted: boolean;
  onLink: (link: PageLink) => void;
}

/** One page, scaled to fit the screen by its own size (pages in a PDF can differ). */
function suppressContextMenu(event: ReactMouseEvent) {
  event.preventDefault();
}

function Slide({ doc, pageNumber, viewport, container, isCurrent, isInverted, onLink }: SlideProps) {
  const [size, setSize] = useState<PageSize | null>(null);
  useEffect(() => {
    let isCancelled = false;
    doc
      .getPage(pageNumber)
      .then((page) => {
        const { width, height } = page.getViewport({ scale: 1 });
        if (!isCancelled) setSize({ width, height });
      })
      .catch((error: unknown) => {
        if (!isCancelled) console.error(`[pdf] failed to load page ${pageNumber}`, error);
      });
    return () => {
      isCancelled = true;
    };
  }, [doc, pageNumber]);

  const scale = size ? Math.min(viewport.width / size.width, viewport.height / size.height) : 0;
  const [settledScale, setSettledScale] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledScale(scale), RENDER_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [scale]);

  if (!size) return null;
  return (
    <div className={`absolute inset-0 flex items-center justify-center ${isCurrent ? '' : 'invisible'}`}>
      <PdfPage
        doc={doc}
        pageNumber={pageNumber}
        scale={scale}
        renderScale={settledScale || scale}
        baseSize={size}
        scroller={container}
        isInverted={isInverted}
        isBackground={!isCurrent}
        query=""
        currentOrdinal={null}
        focusNonce={0}
        onContextMenu={suppressContextMenu}
        onLink={onLink}
      />
    </div>
  );
}

interface PdfPresentationProps {
  doc: PDFDocumentProxy;
  startPage: number;
  isInverted: boolean;
  /** Gets the page that was showing. */
  onClose: (page: number) => void;
}

/** Fullscreen slideshow of a PDF, one page at a time on black. Click, arrows, Space or a clicker
 *  to move; Esc to leave. The neighbouring pages stay rendered but invisible, so steps are instant. */
export function PdfPresentation({ doc, startPage, isInverted, onClose }: PdfPresentationProps) {
  const [page, setPage] = useState(startPage);
  const [viewport, setViewport] = useState(readViewport);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [isIdle, setIsIdle] = useState(false);
  const idleTimerRef = useRef<number | undefined>(undefined);
  const pageCount = doc.numPages;
  useFullscreenWindow();

  function step(delta: number) {
    setPage((current) => Math.min(pageCount, Math.max(1, current + delta)));
  }

  function wake() {
    setIsIdle(false);
    window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => setIsIdle(true), IDLE_MS);
  }

  useEffect(() => {
    wake();
    return () => window.clearTimeout(idleTimerRef.current);
  }, []);

  useEffect(() => {
    const handleResize = () => setViewport(readViewport());
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Take focus from the editor or viewer underneath, and hand it back at the end.
  useEffect(() => {
    if (!container) return;
    const previous = document.activeElement;
    container.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, [container]);

  // Captured on the window and stopped there, so no app shortcut fires behind the slides.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      event.stopPropagation();
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      if (event.key === 'Escape') onClose(page);
      else if (event.key === ' ' && event.shiftKey) step(-1);
      else if (NEXT_KEYS.has(event.key)) step(1);
      else if (PREVIOUS_KEYS.has(event.key)) step(-1);
      else if (event.key === 'Home') setPage(1);
      else if (event.key === 'End') setPage(pageCount);
    }
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [page, pageCount, onClose]);

  function handleMouseMove(event: ReactMouseEvent) {
    // Hiding the cursor can itself fire a move that goes nowhere.
    if (event.movementX !== 0 || event.movementY !== 0) wake();
  }

  function handleClick(event: ReactMouseEvent) {
    // Links on the page do their own thing.
    if (event.target instanceof Element && event.target.closest('button')) return;
    step(1);
  }

  const followLink = useStableEvent(({ url, dest }: PageLink) => {
    if (!dest) {
      if (url) openExternal(url);
      return;
    }
    resolveDest(doc, dest)
      .then((target) => {
        if (target) setPage(target.page);
      })
      .catch((error: unknown) => console.error('[pdf] failed to resolve a link destination', error));
  });

  const mountedPages = [page - 1, page, page + 1].filter((number) => number >= 1 && number <= pageCount);

  return createPortal(
    <div
      ref={setContainer}
      role="dialog"
      aria-modal="true"
      aria-label="PDF presentation"
      tabIndex={-1}
      onClick={handleClick}
      onMouseMove={handleMouseMove}
      className={`pdf-presentation fixed inset-0 z-[200] overflow-hidden bg-black outline-none ${isIdle ? 'is-idle' : ''}`}
    >
      {container &&
        mountedPages.map((number) => (
          <Slide
            key={number}
            doc={doc}
            pageNumber={number}
            viewport={viewport}
            container={container}
            isCurrent={number === page}
            isInverted={isInverted}
            onLink={followLink}
          />
        ))}
      <span
        className={`pointer-events-none absolute bottom-4 right-4 rounded-full bg-black/60 px-2.5 py-1 text-white tabular-nums transition-opacity duration-panel ease-panel ${
          isIdle ? 'opacity-0' : 'opacity-100'
        }`}
        style={{ fontSize: 'var(--font-size-sm)' }}
      >
        {page} / {pageCount} · esc to exit
      </span>
    </div>,
    document.body,
  );
}
