import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import {
  ArrowsOutLineHorizontal,
  BookOpen,
  CaretDown,
  CaretUp,
  CircleHalf,
  FolderOpen,
  FrameCorners,
  MagnifyingGlass,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Presentation,
  SidebarSimple,
  X,
} from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { loadPdfDocument } from './loadPdfDocument';
import { ContextMenu } from '../ui/ContextMenu';
import { useStableEvent } from '../ui/useStableEvent';
import { PacketIconButton } from '../layout/SidebarPacket';
import { useSmoothWheelScroll } from '../layout/useSmoothWheelScroll';
import { copyPageImage, findPageImages, imageAt, type PageImage } from './pdfImages';
import { countPageMatches, locateMatch } from './pdfSearch';
import type { PageSize, ReadingSpot } from './pdfGeometry';
import { loadSpot, openExternal, resolveDest, saveSpot, type PdfDest } from './pdfNavigation';
import { INVERT_FILTER, PdfPage, RENDER_SETTLE_MS } from './PdfPage';
import { usePageZoom, useSettledScale, ZOOM_STEP } from './usePageZoom';
import { PdfPresentation } from './PdfPresentation';
import { PdfSidebar, sidebarWidth, type OutlineItem, type SidebarTab } from './PdfSidebar';
import { TOOL_STRIP_CLASS, ToolButton, ToolDivider } from '../editor/FormatToolbar';
import { PaneToolbar } from '../layout/paneContext';
import { usePanelLayoutStore } from '../layout/panelLayoutStore';

const PAGE_GAP_PX = 12;
const SIDE_PADDING_PX = 16;
/** Room for the scrollbar so "fit width" never causes a horizontal scroll. */
const SCROLLBAR_ALLOWANCE_PX = 12;
/** ↑/↓ scroll this far per press. */
const ARROW_SCROLL_PX = 80;
/** A ←/→ jump counts as "in flight" this long, so quick repeats step on from its target. */
const PAGE_KEY_SETTLE_MS = 600;

/** Shared, so the memoized sidebar sees the same empty list every render. */
const NO_COUNTS: number[] = [];

/** Zoom per PDF path, kept for the session so switching tabs (which unmounts
 *  the viewer) doesn't reset it. Deliberately not persisted across launches. */
const zoomByPath = new Map<string, number>();
/** Thumbnail column open/closed, remembered for the session across viewers. */
let isThumbnailsOpenDefault = true;
/** Sidebar tab and two-page spread, likewise session-wide. */
let sidebarTabDefault: SidebarTab = 'thumbnails';
let isSpreadDefault = false;

/** Width left for the pages themselves in a pane this wide: "fit width" fills exactly this. */
function pagesWidth(paneWidth: number, columns: number): number {
  return paneWidth - SIDE_PADDING_PX * 2 - SCROLLBAR_ALLOWANCE_PX - (columns - 1) * PAGE_GAP_PX;
}

interface PdfViewerProps {
  /** Absolute path of the PDF. */
  path: string;
  /** Extra controls at the toolbar's right edge (e.g. "+ add note"). */
  children?: ReactNode;
  /** Scrolls smoothly to `page` each time `nonce` changes (note anchors drive this). */
  scrollTarget?: { page: number; nonce: number } | null;
  /** Adds "create anchor" to the page right-click menu; omit to hide it. */
  onCreateAnchor?: (page: number) => void;
}

/** Dark, app-styled PDF viewer (pdf.js draws the pages; everything around
 *  them is ours). View-only: text selection and links, no annotation. Zoom is a
 *  multiplier on the fit-to-width scale, so resizing the pane keeps "fit" —
 *  except while an app sidebar is shown/hidden, when the on-screen size is held instead. */
export function PdfViewer({ path, children, scrollTarget, onCreateAnchor }: PdfViewerProps) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const cancelSmoothScroll = useSmoothWheelScroll(useMemo(() => ({ current: scroller }), [scroller]), true);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [baseSize, setBaseSize] = useState<PageSize | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const { zoom, zoomRef, jumpZoomTo, animateZoomTo, restoreAnchor } = usePageZoom({
    scroller,
    initialZoom: zoomByPath.get(path) ?? 1,
    onZoom: (next) => zoomByPath.set(path, next),
  });
  const [isInverted, setIsInverted] = useState(false);
  const [isPresenting, setIsPresenting] = useState(false);
  const [isThumbnailsOpen, setIsThumbnailsOpen] = useState(isThumbnailsOpenDefault);
  const [currentPage, setCurrentPage] = useState(1);
  const scrollRatioRef = useRef(0);
  const resizeSpotRef = useRef<ReadingSpot | null>(null);
  const spreadSpotRef = useRef<ReadingSpot | null>(null);
  const pageTextsRef = useRef<Promise<string[][]> | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [counts, setCounts] = useState<number[]>([]);
  const [matchIndex, setMatchIndex] = useState(0);
  const [focusNonce, setFocusNonce] = useState(0);
  const [isSpread, setIsSpread] = useState(isSpreadDefault);
  // A spread fits two pages (and the gap between them) across the width.
  const columns = isSpread ? 2 : 1;
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>(sidebarTabDefault);
  const [outline, setOutline] = useState<OutlineItem[] | null>(null);
  /** Saved reading spot, applied once the pages are first laid out. */
  const restoreRef = useRef<ReadingSpot | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Where a ←/→ jump is heading, so a quick repeat steps on from there, not from the page still in view. */
  const pendingPageRef = useRef<{ page: number; until: number } | null>(null);

  useEffect(() => {
    let isCancelled = false;
    setDoc(null);
    setIsPresenting(false);
    setError(null);
    jumpZoomTo(zoomByPath.get(path) ?? 1);
    setCurrentPage(1);
    scrollRatioRef.current = 0;
    resizeSpotRef.current = null;
    spreadSpotRef.current = null;
    restoreRef.current = loadSpot(path);
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    pageTextsRef.current = null;
    setCounts([]);
    setOutline(null);
    const task = loadPdfDocument(path);
    task.promise
      .then(async (loaded) => {
        const first = await loaded.getPage(1);
        if (isCancelled) return;
        const viewport = first.getViewport({ scale: 1 });
        setBaseSize({ width: viewport.width, height: viewport.height });
        setDoc(loaded);
      })
      .catch((cause: unknown) => {
        if (!isCancelled) setError(cause instanceof Error ? cause.message : String(cause));
      });
    return () => {
      isCancelled = true;
      void task.destroy();
    };
  }, [path]);

  useEffect(() => () => {
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
  }, []);

  useEffect(() => {
    if (!doc) return;
    let isCancelled = false;
    doc
      .getOutline()
      .then((loaded) => {
        if (!isCancelled) setOutline(loaded && loaded.length > 0 ? loaded : null);
      })
      .catch((cause: unknown) => console.error('[pdf] failed to read the outline', cause));
    return () => {
      isCancelled = true;
    };
  }, [doc]);

  useEffect(() => {
    if (!scroller) return;
    // Unthrottled so pages track a sliding thumbnail column / note pane every frame:
    // a re-fit only resizes the slots; the crisp re-render waits for renderScale to settle.
    let observedWidth = 0;
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === observedWidth) return;
      const oldFit = pagesWidth(observedWidth, columnsRef.current);
      observedWidth = entry.contentRect.width;
      const newFit = pagesWidth(observedWidth, columnsRef.current);
      // Sidebars or focus mode sliding: cancel out the re-fit so the pages stay the same size.
      // Not clamped, so toggling back always returns to the original zoom.
      if (usePanelLayoutStore.getState().isToggling && oldFit > 0 && newFit > 0) {
        jumpZoomTo(zoomRef.current * (oldFit / newFit));
      }
      resizeSpotRef.current ??= readingSpot();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { resizeSpotRef.current = null; }, RENDER_SETTLE_MS);
      setContainerWidth(observedWidth);
    });
    observer.observe(scroller);
    return () => {
      observer.disconnect();
      clearTimeout(resizeTimer);
      resizeSpotRef.current = null;
    };
  }, [scroller, path]);

  const fitScale =
    baseSize && containerWidth > 0
      ? pagesWidth(containerWidth, columns) / (baseSize.width * columns)
      : 0;
  const scale = fitScale * zoom;
  const renderScale = useSettledScale(scale);

  // Zooms keep the point under the cursor fixed; the first layout restores the saved spot;
  // other scale changes (pane resize) keep the reading position.
  useLayoutEffect(() => {
    if (!scroller) return;
    const isAnchored = restoreAnchor();
    const restore = restoreRef.current;
    const spreadSpot = spreadSpotRef.current;
    spreadSpotRef.current = null;
    const resizeSpot = resizeSpotRef.current;
    if (isAnchored) {
      // The point under the cursor stays put.
    } else if (restore && scrollToSpot(restore.page, restore.fraction, 0)) {
      restoreRef.current = null;
    } else if (spreadSpot && scrollToSpot(spreadSpot.page, spreadSpot.fraction, 0)) {
      resizeSpotRef.current = null;
    } else if (resizeSpot && scrollToSpot(resizeSpot.page, resizeSpot.fraction, 0)) {
      // Keep the same point on the page as its dimensions change.
    } else {
      scroller.scrollTop = scrollRatioRef.current * scroller.scrollHeight;
    }
  }, [scroller, scale, doc, isSpread]);

  function pageSlots(): HTMLElement[] {
    return Array.from(scroller?.querySelectorAll<HTMLElement>('[data-page]') ?? []);
  }

  /** The page at the view's top edge and how far down it that edge sits (a spread row counts as its first page). */
  function readingSpot(): ReadingSpot | null {
    if (!scroller) return null;
    const top = scroller.getBoundingClientRect().top + scroller.clientTop;
    let spot: ReadingSpot | null = null;
    let rowTop = -1;
    for (const slot of pageSlots()) {
      const box = slot.getBoundingClientRect();
      if (spot && box.top > top) break;
      if (box.top !== rowTop) spot = { page: Number(slot.dataset.page), fraction: (top - box.top) / box.height };
      rowTop = box.top;
    }
    return spot;
  }

  function handleScroll() {
    if (!scroller) return;
    scrollRatioRef.current = scroller.scrollTop / scroller.scrollHeight;
    const probe = scroller.scrollTop + scroller.clientHeight / 3;
    let page = 1;
    let rowTop = -1;
    for (const slot of pageSlots()) {
      if (slot.offsetTop > probe) break;
      // A spread row's pages share a top; the row counts as its left (first) page.
      if (slot.offsetTop !== rowTop) page = Number(slot.dataset.page);
      rowTop = slot.offsetTop;
    }
    setCurrentPage(page);
    // Remember the spot once scrolling settles.
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(() => {
      const spot = readingSpot();
      if (spot && !restoreRef.current) saveSpot(path, spot);
    }, RENDER_SETTLE_MS);
  }

  const activeQuery = query.trim() ? query : '';
  const totalMatches = counts.reduce((sum, count) => sum + count, 0);
  const located = useMemo(() => locateMatch(counts, matchIndex), [counts, matchIndex]);

  /** Every page's text-item strings, extracted once per document on first search. */
  function loadPageTexts(loaded: PDFDocumentProxy): Promise<string[][]> {
    pageTextsRef.current ??= Promise.all(
      Array.from({ length: loaded.numPages }, async (_, index) => {
        const content = await (await loaded.getPage(index + 1)).getTextContent();
        return content.items.flatMap((item) => ('str' in item ? [item.str] : []));
      }),
    );
    return pageTextsRef.current;
  }

  useEffect(() => {
    if (!doc || !activeQuery) {
      setCounts([]);
      return;
    }
    let isCancelled = false;
    loadPageTexts(doc)
      .then((pages) => {
        if (isCancelled) return;
        setCounts(countPageMatches(pages, activeQuery));
        setMatchIndex(0);
        setFocusNonce((nonce) => nonce + 1);
      })
      .catch((cause: unknown) => console.error('[pdf] search failed', cause));
    return () => {
      isCancelled = true;
    };
  }, [doc, activeQuery]);

  /** Scrolls so the point `fraction` of the way down `page` sits `margin` px below the view's top.
   *  False when that page isn't laid out yet. */
  function scrollToSpot(page: number, fraction: number, margin = PAGE_GAP_PX, isSmooth = false): boolean {
    const target = doc ? Math.min(doc.numPages, Math.max(1, page)) : page;
    const slot = scroller?.querySelector<HTMLElement>(`[data-page="${target}"]`);
    if (!scroller || !slot) return false;
    const box = slot.getBoundingClientRect();
    const top = scroller.scrollTop + box.top - scroller.getBoundingClientRect().top - scroller.clientTop;
    scroller.scrollTo({ top: top + fraction * box.height - margin, behavior: isSmooth ? 'smooth' : 'auto' });
    return true;
  }

  function scrollToPage(page: number, isSmooth = false) {
    scrollToSpot(page, 0, PAGE_GAP_PX, isSmooth);
  }

  /** Internal links and outline entries jump to their exact spot; external ones open in the browser. */
  function followLink({ url, dest }: { url: string | null; dest: PdfDest | null }) {
    if (!dest) {
      if (url) openExternal(url);
      return;
    }
    if (!doc) return;
    resolveDest(doc, dest)
      .then((target) => {
        if (target) scrollToSpot(target.page, target.fraction ?? 0);
        else console.warn('[pdf] link destination not found', dest);
      })
      .catch((cause: unknown) => console.error('[pdf] failed to resolve a link destination', cause));
  }

  const isLaidOut = scale > 0;
  useEffect(() => {
    if (scrollTarget && isLaidOut) scrollToPage(scrollTarget.page, true);
  }, [scrollTarget, isLaidOut]);

  const [menu, setMenu] = useState<{ x: number; y: number; page: number; selection: string; image: { pdfPage: PDFPageProxy; box: PageImage } | null } | null>(null);
  function handlePageContextMenu(event: ReactMouseEvent, page: number) {
    event.preventDefault();
    const { clientX, clientY } = event;
    const slotRect = event.currentTarget.getBoundingClientRect();
    setMenu({ x: clientX, y: clientY, page, selection: window.getSelection()?.toString() ?? '', image: null });
    if (!doc) return;
    // Finding the image under the cursor needs the page's operator list, so its menu item shows up a moment later.
    void doc
      .getPage(page)
      .then(async (pdfPage) => {
        const box = imageAt(await findPageImages(doc, pdfPage), (clientX - slotRect.left) / scale, (clientY - slotRect.top) / scale);
        return box && { pdfPage, box };
      })
      .then((image) => {
        if (image) setMenu((current) => (current && current.x === clientX && current.y === clientY ? { ...current, image } : current));
      })
      .catch((error: unknown) => console.error('[pdf] failed to look up the image under the cursor', error));
  }
  async function copyImage({ pdfPage, box }: NonNullable<NonNullable<typeof menu>['image']>) {
    // Called straight from the click: the clipboard write must start inside the user gesture.
    try {
      await copyPageImage(pdfPage, box);
    } catch (error: unknown) {
      console.error('[pdf] failed to copy image', error);
    }
  }
  const menuItems = menu
    ? [
        ...(menu.selection
          ? [{ label: 'copy', onSelect: () => void navigator.clipboard.writeText(menu.selection) }]
          : []),
        ...(menu.image ? [{ label: 'copy image', onSelect: () => void copyImage(menu.image as NonNullable<typeof menu.image>) }] : []),
        ...(onCreateAnchor ? [{ label: `create anchor · p.${menu.page}`, onSelect: () => onCreateAnchor(menu.page) }] : []),
      ]
    : [];

  // Bring the current hit's page into view. An already-rendered page scrolls to
  // the exact mark itself (PdfPage); this covers pages not rendered yet, which
  // then scroll to the mark as soon as their text layer appears.
  useEffect(() => {
    if (!located || scroller?.querySelector('.pdf-hit-current')) return;
    scrollToPage(located.page);
  }, [located, focusNonce]);

  function goToPage(raw: string) {
    const page = Number(raw);
    if (!doc || !Number.isInteger(page)) return;
    scrollToPage(Math.min(doc.numPages, Math.max(1, page)));
  }

  function stepMatch(delta: number) {
    if (totalMatches === 0) return;
    setMatchIndex((index) => (index + delta + totalMatches) % totalMatches);
    setFocusNonce((nonce) => nonce + 1);
  }

  function closeSearch() {
    setIsSearchOpen(false);
    setQuery('');
  }

  function toggleThumbnails() {
    isThumbnailsOpenDefault = !isThumbnailsOpen;
    setIsThumbnailsOpen(isThumbnailsOpenDefault);
  }

  function changeSidebarTab(tab: SidebarTab) {
    sidebarTabDefault = tab;
    setSidebarTab(tab);
  }

  function toggleSpread() {
    cancelSmoothScroll.current();
    if (scroller) scroller.scrollTo({ top: scroller.scrollTop, behavior: 'instant' });
    spreadSpotRef.current = readingSpot();
    isSpreadDefault = !isSpread;
    setIsSpread(isSpreadDefault);
  }

  /** Zooms so the whole current page fits the pane, then brings its top into view. */
  function fitWholePage() {
    if (!scroller || !baseSize || fitScale <= 0) return;
    const heightFit = (scroller.clientHeight - PAGE_GAP_PX * 2) / (baseSize.height * fitScale);
    const page = currentPage;
    animateZoomTo(Math.min(1, heightFit), () => scrollToPage(page, true));
  }

  /** ←/→ step a page (a spread row in spread mode); ↑/↓ scroll — both smoothly. */
  function handleArrowKey(event: ReactKeyboardEvent) {
    if (!scroller || !doc) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      scroller.scrollBy({ top: event.key === 'ArrowDown' ? ARROW_SCROLL_PX : -ARROW_SCROLL_PX, behavior: 'smooth' });
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const now = performance.now();
    const pending = pendingPageRef.current;
    const from = pending && pending.until > now ? pending.page : currentPage;
    const step = (event.key === 'ArrowRight' ? 1 : -1) * columns;
    const page = Math.min(doc.numPages, Math.max(1, from + step));
    pendingPageRef.current = { page, until: now + PAGE_KEY_SETTLE_MS };
    scrollToPage(page, true);
  }

  /** Leaves the viewer on the slide the presentation ended on. */
  function endPresentation(page: number) {
    setIsPresenting(false);
    if (page !== currentPage) scrollToPage(page);
  }

  function handleKeyDown(event: ReactKeyboardEvent) {
    if (event.metaKey && event.shiftKey && event.code === 'KeyF') {
      event.preventDefault();
      if (doc) setIsPresenting(true);
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === 'f') {
      event.preventDefault();
      setIsSearchOpen(true);
      searchInputRef.current?.select();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // Arrow keys keep their meaning while typing (search box, page number).
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    handleArrowKey(event);
  }

  // Stable callbacks, so the memoized pages and sidebar skip renders that don't concern them.
  const pageOnContextMenu = useStableEvent(handlePageContextMenu);
  const onFollowLink = useStableEvent(followLink);
  const sidebarOnTabChange = useStableEvent(changeSidebarTab);
  const sidebarOnSelectPage = useStableEvent((page: number) => scrollToPage(page));

  const rows = doc ? Array.from({ length: Math.ceil(doc.numPages / columns) }, (_, row) => row * columns + 1) : [];

  return (
    <div
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      className="flex h-full min-w-0 flex-1 flex-col bg-bg outline-none"
    >
      <PaneToolbar>
      <div role="toolbar" aria-label="PDF controls" className={`${TOOL_STRIP_CLASS} gap-1`}>
        <ToolButton
          label={isThumbnailsOpen ? 'Hide thumbnails' : 'Show thumbnails'}
          Icon={SidebarSimple}
          onRun={toggleThumbnails}
          isActive={isThumbnailsOpen}
          isDisabled={!doc}
        />
        {/* mx-auto, not justify-center: stays centered but scrolls from the left edge when too narrow. */}
        <div className="mx-auto flex w-max items-center gap-0.5">
          <ToolButton label="Zoom out" Icon={MagnifyingGlassMinus} onRun={() => animateZoomTo(zoomRef.current / ZOOM_STEP)} isDisabled={!doc} />
          <span className="w-12 shrink-0 text-center text-fg-muted tabular-nums" style={{ fontSize: 'var(--font-size-sm)' }}>
            {doc ? `${Math.round(scale * 100)}%` : ''}
          </span>
          <ToolButton label="Zoom in" Icon={MagnifyingGlassPlus} onRun={() => animateZoomTo(zoomRef.current * ZOOM_STEP)} isDisabled={!doc} />
          <ToolButton label="Fit width" Icon={ArrowsOutLineHorizontal} onRun={() => animateZoomTo(1)} isDisabled={!doc} />
          <ToolButton label="Fit whole page" Icon={FrameCorners} onRun={fitWholePage} isDisabled={!doc} />
          <ToolButton
            label={isSpread ? 'Single pages' : 'Two-page spread'}
            Icon={BookOpen}
            onRun={toggleSpread}
            isActive={isSpread}
            isDisabled={!doc}
          />
          <ToolDivider />
          <ToolButton
            label={isInverted ? 'Normal colors' : 'Invert colors'}
            Icon={CircleHalf}
            onRun={() => setIsInverted((value) => !value)}
            isActive={isInverted}
          />
          <ToolButton label="Find in PDF" Icon={MagnifyingGlass} onRun={() => setIsSearchOpen((isOpen) => !isOpen)} isActive={isSearchOpen} isDisabled={!doc} />
          <ToolButton label="Present (⇧⌘F)" Icon={Presentation} onRun={() => setIsPresenting(true)} isDisabled={!doc} />
          <ToolButton label="Reveal in Finder" Icon={FolderOpen} onRun={() => void revealItemInDir(path)} />
          {doc && (
            <>
              <ToolDivider />
              <span className="flex shrink-0 items-center gap-1 text-fg-muted tabular-nums" style={{ fontSize: 'var(--font-size-sm)' }}>
                <input
                  aria-label="page number"
                  value={pageDraft ?? String(currentPage)}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => setPageDraft(event.target.value)}
                  onBlur={() => setPageDraft(null)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') goToPage(pageDraft ?? '');
                    if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
                  }}
                  className="bg-white px-1 text-center leading-tight text-black outline-none focus:ring-1 focus:ring-accent-link"
                  // Hug the digits (box-sizing is border-box, so add the 2×4px padding).
                  style={{ width: `calc(${Math.max(1, (pageDraft ?? String(currentPage)).length)}ch + 8px)` }}
                />
                / {doc.numPages}
              </span>
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">{children}</div>
      </div>
      </PaneToolbar>
      {isSearchOpen && (
        <div className="flex shrink-0 items-center gap-1 border-b border-border-subtle px-2 py-1">
          <input
            ref={searchInputRef}
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') stepMatch(event.shiftKey ? -1 : 1);
              if (event.key === 'Escape') closeSearch();
            }}
            placeholder="find in pdf"
            className="min-w-0 flex-1 bg-transparent text-fg-prominent outline-none placeholder:text-fg-faint"
            style={{ fontSize: 'var(--font-size-sm)' }}
          />
          <span className="text-fg-faint" style={{ fontSize: 'var(--font-size-xs)' }}>
            {activeQuery ? `${totalMatches === 0 ? 0 : matchIndex + 1} / ${totalMatches}` : ''}
          </span>
          <PacketIconButton title="previous match" onClick={() => stepMatch(-1)} isDisabled={totalMatches === 0}>
            <CaretUp size={ICON_SIZE.md} />
          </PacketIconButton>
          <PacketIconButton title="next match" onClick={() => stepMatch(1)} isDisabled={totalMatches === 0}>
            <CaretDown size={ICON_SIZE.md} />
          </PacketIconButton>
          <PacketIconButton title="close search" onClick={closeSearch}>
            <X size={ICON_SIZE.md} />
          </PacketIconButton>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {doc && baseSize && (
          <>
            {/* Spacer: pushes the pages aside only when the column is pinned open. */}
            <div
              className="shrink-0 transition-[width] duration-panel ease-panel"
              style={{ width: isThumbnailsOpen ? sidebarWidth(sidebarTab, outline !== null) : 0 }}
            />
            {/* The column floats over the spacer and slides in step with it. */}
            <div
              inert={!isThumbnailsOpen}
              className="absolute inset-y-0 left-0 z-10 bg-bg transition-transform duration-panel ease-panel"
              style={{ transform: isThumbnailsOpen ? 'translateX(0)' : 'translateX(-100%)' }}
            >
              <PdfSidebar
                doc={doc}
                baseSize={baseSize}
                currentPage={currentPage}
                matchCounts={activeQuery ? counts : NO_COUNTS}
                isInverted={isInverted}
                invertFilter={INVERT_FILTER}
                outline={outline}
                tab={sidebarTab}
                onTabChange={sidebarOnTabChange}
                onSelectPage={sidebarOnSelectPage}
                onSelectOutline={onFollowLink}
              />
            </div>
          </>
        )}
        <div
          // Auto margins (not items-center) center pages: once a zoomed page is wider than the pane they
          // collapse to 0, so the overflow is all on the right and the left edge stays scrollable.
          ref={setScroller}
          onScroll={handleScroll}
          onWheel={() => { resizeSpotRef.current = null; }}
          className="pdf-scroll relative flex min-h-0 min-w-0 flex-1 flex-col items-start overflow-auto [&>*]:mx-auto"
          style={{ gap: PAGE_GAP_PX, padding: `${PAGE_GAP_PX}px ${SIDE_PADDING_PX}px`, overflowAnchor: 'none' }}
        >
          {error && (
            <span className="mt-6 text-accent-link-broken" style={{ fontSize: 'var(--font-size-sm)' }}>
              [couldn't open this PDF: {error}]
            </span>
          )}
          {!doc && !error && (
            <span className="mt-6 text-fg-faint" style={{ fontSize: 'var(--font-size-sm)' }}>
              loading…
            </span>
          )}
          {doc &&
            baseSize &&
            scale > 0 &&
            rows.map((first) => (
              // One page per row, or a spread pair (1-2, 3-4, …).
              <div key={first} className="flex shrink-0 items-start" style={{ gap: PAGE_GAP_PX }}>
                {Array.from({ length: Math.min(columns, doc.numPages - first + 1) }, (_, offset) => first + offset).map((pageNumber) => (
                  <PdfPage
                    key={pageNumber}
                    doc={doc}
                    pageNumber={pageNumber}
                    scale={scale}
                    renderScale={renderScale}
                    baseSize={baseSize}
                    scroller={scroller}
                    isInverted={isInverted}
                    query={activeQuery}
                    currentOrdinal={located?.page === pageNumber ? located.ordinal : null}
                    focusNonce={focusNonce}
                    onContextMenu={pageOnContextMenu}
                    onLink={onFollowLink}
                  />
                ))}
              </div>
            ))}
        </div>
      </div>
      {isPresenting && doc && (
        <PdfPresentation doc={doc} startPage={currentPage} isInverted={isInverted} onClose={endPresentation} />
      )}
      {menu && menuItems.length > 0 && (
        <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />
      )}
    </div>
  );
}
