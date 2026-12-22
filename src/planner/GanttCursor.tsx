import { useEffect, useState, type RefObject } from 'react';
import { addDays } from './routineWeek';

/** Half the callout's width, about: near the name column it stops here instead of sliding under it. */
const CALLOUT_HALF_PX = 44;

interface GanttCursorProps {
  scrollerRef: RefObject<HTMLDivElement | null>;
  /** First day on the timeline (YYYY-MM-DD), and how many it has; the last one is today. */
  start: string;
  dayCount: number;
  pxPerDay: number;
  nameWidth: number;
  /** Where the line starts, under the callout. */
  lineTop: number;
}

/** A line under the pointer with the date it is on. Keeps its own state, so following the mouse redraws only this and not the rows. */
export function GanttCursor({ scrollerRef, start, dayCount, pxPerDay, nameWidth, lineTop }: GanttCursorProps) {
  /** Pointer position within the scroller's view; the scroll offset is kept too, since scrolling moves the days under a still pointer. */
  const [viewX, setViewX] = useState<number | null>(null);
  const [scrollLeft, setScrollLeft] = useState(0);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const track = () => setScrollLeft(scroller.scrollLeft);
    const move = (event: PointerEvent) => {
      track();
      setViewX(event.clientX - scroller.getBoundingClientRect().left);
    };
    const leave = () => setViewX(null);
    scroller.addEventListener('pointermove', move);
    scroller.addEventListener('pointerleave', leave);
    scroller.addEventListener('scroll', track);
    return () => {
      scroller.removeEventListener('pointermove', move);
      scroller.removeEventListener('pointerleave', leave);
      scroller.removeEventListener('scroll', track);
    };
  }, [scrollerRef]);

  if (viewX === null || viewX < nameWidth) return null;
  const x = scrollLeft + viewX - nameWidth;
  const day = Math.floor(x / pxPerDay);
  if (day >= dayCount) return null; // nothing after today
  const label = new Date(`${addDays(start, day)}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

  return (
    <div aria-hidden className="pointer-events-none absolute inset-y-0 z-[3]" style={{ left: nameWidth }}>
      <span className="absolute bottom-0 w-px bg-fg-muted" style={{ left: x, top: lineTop }} />
      <span
        className="absolute top-1 -translate-x-1/2 whitespace-nowrap rounded-full border border-border-strong bg-bg-packet-active px-2 tabular-nums text-fg-prominent"
        style={{ left: Math.max(x, scrollLeft + CALLOUT_HALF_PX), fontSize: 'var(--font-size-xs)' }}
      >
        {label}
      </span>
    </div>
  );
}
