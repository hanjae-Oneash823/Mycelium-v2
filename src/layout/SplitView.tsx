import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { PANE_DROP_PREFIX, PaneProvider } from './paneContext';
import { dividerOffsets, evenTracks, gridFor, moveDivider } from './splitLayout';

/** Pointer travel before a press on a pane header counts as a reorder drag. */
const DRAG_THRESHOLD_PX = 4;
/** Hit width of the invisible resize handle centred on each pane border. */
const DIVIDER_HIT_PX = 8;
/** The border's highlight: invisible at rest (the 1px grid gap is the line),
 *  accent-coloured while the handle is hovered or dragged. */
const DIVIDER_LINE_CLASS =
  'self-stretch bg-[color:var(--accent-link)] opacity-0 transition-opacity duration-panel ease-panel group-hover:opacity-100 group-active:opacity-100';

interface SplitViewProps {
  /** Tab ids in pane order (2–4). */
  panes: string[];
  focusedId: string;
  labelOf: (id: string) => string;
  onFocus: (id: string) => void;
  onReorder: (draggedId: string, targetId: string, placeAfter: boolean) => void;
  renderPane: (id: string) => ReactNode;
}

interface TrackSizes {
  count: number;
  columns: number[];
  rows: number[];
}

function evenSizes(count: number): TrackSizes {
  const grid = gridFor(count);
  return { count, columns: evenTracks(grid.columns), rows: evenTracks(grid.rows) };
}

/** Saved pane shares, keyed by the split's members (order-free, so swapping
 *  panes keeps the borders where they were). */
const SIZES_STORAGE_KEY = 'auxin:split-sizes';

function readSavedSizes(): Record<string, TrackSizes> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SIZES_STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, TrackSizes>) : {};
  } catch {
    return {};
  }
}

// ponytail: entries for dissolved splits are never pruned; prune against open splits if this grows.
let savedSizes = readSavedSizes();

function setSizes(key: string, sizes: TrackSizes): void {
  savedSizes = { ...savedSizes, [key]: sizes };
}

function persistSizes(): void {
  window.localStorage.setItem(SIZES_STORAGE_KEY, JSON.stringify(savedSizes));
}

const splitKey = (panes: string[]) => [...panes].sort().join('\n');

const toTemplate = (tracks: number[]) => tracks.map((share) => `minmax(0, ${share}fr)`).join(' ');

/** Two to four tabs side by side (four as a 2×2 grid) with draggable borders,
 *  one shared tool strip on top that the focused pane fills, and a slim
 *  header per pane that can be dragged onto another pane to swap places. */
export function SplitView({ panes, focusedId, labelOf, onFocus, onReorder, renderPane }: SplitViewProps) {
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const key = splitKey(panes);
  // Bumped on each drag so the saved sizes re-read; the shares are fr units,
  // so they hold through window resizes and sidebar toggles on their own.
  const [, setRevision] = useState(0);
  const stored = savedSizes[key];
  // A pane joining or leaving is a new member set, so it starts evenly spaced.
  const sizes = stored?.count === panes.length ? stored : evenSizes(panes.length);
  const [reorder, setReorder] = useState<{ id: string; overId: string | null } | null>(null);

  function startResize(axis: 'columns' | 'rows', index: number, event: ReactPointerEvent<HTMLDivElement>) {
    const grid = gridRef.current;
    if (!grid) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const rect = grid.getBoundingClientRect();
    const start = axis === 'columns' ? event.clientX : event.clientY;
    const length = axis === 'columns' ? rect.width : rect.height;
    const startSizes = sizes;

    function handleMove(moveEvent: PointerEvent) {
      const position = axis === 'columns' ? moveEvent.clientX : moveEvent.clientY;
      setSizes(key, { ...startSizes, [axis]: moveDivider(startSizes[axis], index, (position - start) / length) });
      setRevision((revision) => revision + 1);
    }
    function handleUp() {
      persistSizes();
      handle.removeEventListener('pointermove', handleMove);
      handle.removeEventListener('pointerup', handleUp);
      handle.removeEventListener('pointercancel', handleUp);
    }
    handle.addEventListener('pointermove', handleMove);
    handle.addEventListener('pointerup', handleUp);
    handle.addEventListener('pointercancel', handleUp);
  }

  function startReorder(id: string, event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let isDragging = false;
    let overId: string | null = null;

    function handleMove(moveEvent: PointerEvent) {
      if (!isDragging && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < DRAG_THRESHOLD_PX) return;
      isDragging = true;
      const pane = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest<HTMLElement>('[data-pane-id]');
      const hoveredId = pane?.dataset.paneId ?? null;
      overId = hoveredId !== id ? hoveredId : null;
      setReorder({ id, overId });
    }
    function handleUp() {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      setReorder(null);
      if (overId) onReorder(id, overId, panes.indexOf(id) < panes.indexOf(overId));
    }
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  }

  return (
    <div className="flex h-full min-w-0 flex-col">
      <div ref={setToolbarHost} className="flex shrink-0 flex-col" />
      <div
        ref={gridRef}
        className="relative grid min-h-0 flex-1 gap-px bg-[color:var(--border-strong)]"
        style={{ gridTemplateColumns: toTemplate(sizes.columns), gridTemplateRows: toTemplate(sizes.rows) }}
      >
        {panes.map((id) => {
          const isFocused = id === focusedId;
          return (
            <section
              key={id}
              data-pane-id={id}
              data-drop-id={`${PANE_DROP_PREFIX}${id}`}
              className="relative flex min-h-0 min-w-0 flex-col bg-bg"
              onPointerDownCapture={() => !isFocused && onFocus(id)}
              onFocusCapture={() => !isFocused && onFocus(id)}
            >
              <div
                onPointerDown={(event) => startReorder(id, event)}
                title="Drag onto another pane to swap"
                className={`h-6 shrink-0 cursor-grab truncate px-2 text-center leading-6 select-none ${
                  isFocused ? 'text-fg-prominent' : 'text-fg-faint'
                }`}
                style={{ fontSize: 'var(--font-size-xs)' }}
              >
                {labelOf(id)}
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                <PaneProvider value={{ isFocused, toolbarHost }}>{renderPane(id)}</PaneProvider>
              </div>
              {reorder?.overId === id && (
                <div aria-hidden className="pointer-events-none absolute inset-0 bg-[color-mix(in_srgb,var(--accent-link)_10%,transparent)]" />
              )}
            </section>
          );
        })}
        {dividerOffsets(sizes.columns).map((offset, i) => (
          <div
            key={`column-${i}`}
            aria-hidden
            onPointerDown={(event) => startResize('columns', i + 1, event)}
            className="group absolute inset-y-0 z-10 flex cursor-col-resize justify-center"
            style={{ left: `calc(${offset * 100}% - ${DIVIDER_HIT_PX / 2}px)`, width: DIVIDER_HIT_PX }}
          >
            <span className={DIVIDER_LINE_CLASS} style={{ width: 1 }} />
          </div>
        ))}
        {dividerOffsets(sizes.rows).map((offset, i) => (
          <div
            key={`row-${i}`}
            aria-hidden
            onPointerDown={(event) => startResize('rows', i + 1, event)}
            className="group absolute inset-x-0 z-10 flex cursor-row-resize flex-col justify-center"
            style={{ top: `calc(${offset * 100}% - ${DIVIDER_HIT_PX / 2}px)`, height: DIVIDER_HIT_PX }}
          >
            <span className={DIVIDER_LINE_CLASS} style={{ height: 1 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
