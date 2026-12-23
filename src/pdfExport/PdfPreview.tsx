import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { ArrowsOutLineHorizontal, MagnifyingGlassMinus, MagnifyingGlassPlus, SidebarSimple } from '@phosphor-icons/react';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { TOOL_STRIP_CLASS, ToolButton } from '../editor/FormatToolbar';
import { useSmoothWheelScroll } from '../layout/useSmoothWheelScroll';
import { openPdfBytes } from '../pdf/loadPdfDocument';
import type { PageSize } from '../pdf/pdfGeometry';
import { openExternal, type PageLink } from '../pdf/pdfNavigation';
import { PdfPage } from '../pdf/PdfPage';
import { PdfThumbnails } from '../pdf/PdfThumbnails';
import { usePageZoom, useSettledScale, ZOOM_STEP } from '../pdf/usePageZoom';
import { useStableEvent } from '../ui/useStableEvent';
import type { ExportPreview, PlacedImage } from './compileNote';
import { MIN_IMAGE_PERCENT } from './usePdfPreview';

const PAGE_GAP_PX = 12;
const SIDE_PADDING_PX = 16;
/** Shared, so the memoized thumbnails see the same empty list every render. */
const NO_COUNTS: number[] = [];
const ignoreContextMenu = () => {};

/** The page a third of the way down the view. */
function pageAt(scroller: HTMLElement): number {
  const probe = scroller.getBoundingClientRect().top + scroller.clientHeight / 3;
  const above = [...scroller.querySelectorAll<HTMLElement>('[data-page]')].filter((page) => page.getBoundingClientRect().top <= probe);
  return Number(above[above.length - 1]?.dataset.page ?? 1);
}

interface ImageHandleProps {
  image: PlacedImage;
  /** Screen pixels per point. */
  scale: number;
  textWidthPt: number;
  isSelected: boolean;
  onSelect: () => void;
  onResize: (percent: number) => void;
}

/** The outline over an image: click to select it, then drag its corner. */
function ImageHandle({ image, scale, textWidthPt, isSelected, onSelect, onResize }: ImageHandleProps) {
  /** Width in points while dragging. */
  const [draft, setDraft] = useState<number | null>(null);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const width = draft ?? image.width;
  const height = image.height * (width / image.width);

  // Images are centered, so the corner moves half as far as the width grows.
  const widthAt = (event: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return image.width;
    const wanted = drag.startWidth + (2 * (event.clientX - drag.startX)) / scale;
    return Math.min(textWidthPt, Math.max((MIN_IMAGE_PERCENT / 100) * textWidthPt, wanted));
  };

  useEffect(() => setDraft(null), [image]);

  return (
    <div
      className="absolute"
      // A click on the page around it deselects.
      onClick={(event) => event.stopPropagation()}
      style={{ left: (image.x + (image.width - width) / 2) * scale, top: image.y * scale, width: width * scale, height: height * scale }}
    >
      <button
        type="button"
        aria-label={`Select image ${image.caption || image.url}`}
        aria-pressed={isSelected}
        onClick={onSelect}
        className={`absolute inset-0 outline-offset-1 outline-accent-link hover:outline hover:outline-1 focus-visible:outline focus-visible:outline-2 ${isSelected ? 'outline outline-2' : ''}`}
      />
      {isSelected && (
        <span
          aria-hidden
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            dragRef.current = { startX: event.clientX, startWidth: image.width };
          }}
          onPointerMove={(event) => dragRef.current && setDraft(widthAt(event))}
          onPointerUp={(event) => {
            if (!dragRef.current) return;
            const percent = Math.round((widthAt(event) / textWidthPt) * 100);
            const hasMoved = event.clientX !== dragRef.current.startX;
            dragRef.current = null;
            if (hasMoved) onResize(percent);
          }}
          onPointerCancel={() => {
            dragRef.current = null;
            setDraft(null);
          }}
          className="absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize touch-none border border-white bg-accent-link"
        />
      )}
    </div>
  );
}

interface OpenPreview {
  document: PDFDocumentProxy;
  /** The first page at scale 1; every page of an export is the same size. */
  baseSize: PageSize;
  preview: ExportPreview;
}

interface PdfPreviewProps {
  preview: ExportPreview;
  /** Id of the selected image. */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onResize: (image: PlacedImage, percent: number) => void;
}

/** Opens each new version, keeping the old one until its replacement is ready. */
function useOpenPreview(preview: ExportPreview): OpenPreview | null {
  const [open, setOpen] = useState<OpenPreview | null>(null);

  useEffect(() => {
    let isStale = false;
    // pdf.js takes the bytes it is given; the preview's stay usable.
    const task = openPdfBytes(preview.pdf.slice());
    task.promise
      .then(async (document) => {
        const { width, height } = (await document.getPage(1)).getViewport({ scale: 1 });
        if (isStale) await task.destroy();
        else setOpen({ document, baseSize: { width, height }, preview });
      })
      .catch((error: unknown) => {
        if (!isStale) console.error('[pdf export] preview failed to open', error);
      });
    return () => {
      isStale = true;
    };
  }, [preview]);

  // Closed once its replacement is on screen, not before.
  useEffect(() => () => void open?.document.loadingTask.destroy(), [open]);
  return open;
}

/** The compiled PDF in the app's own viewer parts, with handles on its images. */
export function PdfPreview({ preview, selectedId, onSelect, onResize }: PdfPreviewProps) {
  const open = useOpenPreview(preview);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [paneWidth, setPaneWidth] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [isThumbnailsOpen, setIsThumbnailsOpen] = useState(true);
  const scrollRatioRef = useRef(0);
  useSmoothWheelScroll(useMemo(() => ({ current: scroller }), [scroller]), true);
  const { zoom, zoomRef, animateZoomTo, restoreAnchor } = usePageZoom({ scroller });

  useEffect(() => {
    if (!scroller) return;
    const observer = new ResizeObserver(([entry]) => setPaneWidth(entry.contentRect.width));
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [scroller]);

  const fitScale = open && paneWidth > 0 ? paneWidth / open.baseSize.width : 0;
  const scale = fitScale * zoom;
  const renderScale = useSettledScale(scale);
  const sizeKey = open && `${open.baseSize.width}x${open.baseSize.height}`;
  const pageCount = open?.document.numPages ?? 0;

  // A zoom keeps the point under the cursor; any other change of size keeps the reading position.
  useLayoutEffect(() => {
    if (scroller && !restoreAnchor()) scroller.scrollTop = scrollRatioRef.current * scroller.scrollHeight;
  }, [scroller, scale]);

  function handleScroll() {
    if (!scroller) return;
    scrollRatioRef.current = scroller.scrollTop / scroller.scrollHeight;
    setCurrentPage(pageAt(scroller));
  }

  const goToPage = useStableEvent((page: number) => {
    const box = scroller?.querySelector<HTMLElement>(`[data-page="${page}"]`)?.getBoundingClientRect();
    if (!scroller || !box) return;
    scroller.scrollBy({ top: box.top - scroller.getBoundingClientRect().top - PAGE_GAP_PX, behavior: 'smooth' });
  });
  const followLink = useStableEvent((link: PageLink) => link.url && openExternal(link.url));

  return (
    <div className="flex h-full flex-col">
      <div role="toolbar" aria-label="Preview controls" className={`${TOOL_STRIP_CLASS} gap-1`}>
        <ToolButton
          label={isThumbnailsOpen ? 'Hide thumbnails' : 'Show thumbnails'}
          Icon={SidebarSimple}
          onRun={() => setIsThumbnailsOpen((isOpen) => !isOpen)}
          isActive={isThumbnailsOpen}
        />
        <div className="mx-auto flex w-max items-center gap-0.5 text-sm tabular-nums text-fg-muted">
          <ToolButton label="Zoom out" Icon={MagnifyingGlassMinus} onRun={() => animateZoomTo(zoomRef.current / ZOOM_STEP)} />
          <span className="w-12 shrink-0 text-center">{open ? `${Math.round(scale * 100)}%` : ''}</span>
          <ToolButton label="Zoom in" Icon={MagnifyingGlassPlus} onRun={() => animateZoomTo(zoomRef.current * ZOOM_STEP)} />
          <ToolButton label="Fit width" Icon={ArrowsOutLineHorizontal} onRun={() => animateZoomTo(1)} />
        </div>
        <span className="shrink-0 text-sm tabular-nums text-fg-muted">{open && `${Math.min(currentPage, pageCount)} / ${pageCount}`}</span>
      </div>
      <div className="flex min-h-0 flex-1">
        {open && isThumbnailsOpen && (
          <div className="shrink-0 border-r border-border-subtle bg-bg">
            <PdfThumbnails
              key={sizeKey}
              doc={open.document}
              baseSize={open.baseSize}
              currentPage={Math.min(currentPage, pageCount)}
              matchCounts={NO_COUNTS}
              isInverted={false}
              invertFilter=""
              onSelect={goToPage}
            />
          </div>
        )}
        <div
          ref={setScroller}
          tabIndex={0}
          aria-label="Pages"
          onScroll={handleScroll}
          onClick={() => onSelect(null)}
          // Auto margins, so a page zoomed wider than the pane can still be scrolled to its left edge.
          className="pdf-scroll relative flex min-w-0 flex-1 flex-col items-start overflow-auto outline-none [&>*]:mx-auto"
          // The scrollbar keeps its room, so "fit width" can't make it come and go.
          style={{ gap: PAGE_GAP_PX, padding: `${PAGE_GAP_PX}px ${SIDE_PADDING_PX}px`, overflowAnchor: 'none', scrollbarGutter: 'stable' }}
        >
          {open && scale > 0 && Array.from({ length: pageCount }, (_, index) => (
            // By position, so an updated page takes over its predecessor's canvas; a new page size starts over.
            <div key={`${sizeKey}-${index}`} role="group" aria-label={`Page ${index + 1} of ${pageCount}`} className="relative shrink-0">
              <PdfPage
                doc={open.document}
                pageNumber={index + 1}
                scale={scale}
                renderScale={renderScale}
                baseSize={open.baseSize}
                scroller={scroller}
                isInverted={false}
                query=""
                currentOrdinal={null}
                focusNonce={0}
                onContextMenu={ignoreContextMenu}
                onLink={followLink}
              />
              {open.preview.images.filter((image) => image.page === index).map((image) => (
                <ImageHandle
                  key={image.id}
                  image={image}
                  scale={scale}
                  textWidthPt={open.preview.page.textWidthPt}
                  isSelected={image.id === selectedId}
                  onSelect={() => onSelect(image.id)}
                  onResize={(percent) => onResize(image, percent)}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
