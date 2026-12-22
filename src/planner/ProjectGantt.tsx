import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useReducedMotion } from 'framer-motion';
import { CaretRight } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { useSmoothWheelScroll } from '../layout/useSmoothWheelScroll';
import type { PlannerNode, Project } from '../db/queries/planner/types';
import { tally } from './arcDerived';
import { todayKey } from './nodeDerived';
import { GanttCursor } from './GanttCursor';
import { ProjectIcon } from './plannerIcons';
import { PANEL_EASE, PANEL_TRANSITION } from './plannerMotion';
import { CARD_SURFACE_CLASS, PANEL_BACKGROUND } from './plannerStyles';
import { daysBetween, finishedPer, finishedSpan, weeksLong, type FinishedSpan } from './finishedSpan';
import { childrenOf, projectColor, subtreeIds } from './projectTree';
import { RenameField } from './RenameField';
import { addDays, weekStartOf } from './routineWeek';
import { Segmented } from './Segmented';

export type GanttZoom = 'quarters' | 'months' | 'weeks';
const ZOOMS: readonly { value: GanttZoom; label: string }[] = [
  { value: 'quarters', label: 'Quarters' },
  { value: 'months', label: 'Months' },
  { value: 'weeks', label: 'Weeks' },
];
const PX_PER_DAY: Record<GanttZoom, number> = { quarters: 2.7, months: 7, weeks: 14 };

const ZOOM_SECONDS = 0.45;
/** Week lines and numbers show from this scale up; below it they would crowd. */
const WEEKS_FROM_PX = 5;
/** Bars draw themselves in one after another, down to this row. */
const STAGGER_MS = 22;
const MAX_STAGGERED_ROWS = 12;

const DAYS_IN_WEEK = 7;
/** The timeline reaches back at least this far, so a brand-new project isn't a sliver. */
const MIN_WEEKS = 8;
const NAME_WIDTH_PX = 248;
/** Room right of today for the last date of a bar that reaches it. */
const TAIL_PX = 150;
const HEADER_HEIGHT_PX = 46;
const ROOT_SIZE = { row: 40, bar: 24 };
const CHILD_SIZE = { row: 32, bar: 20 };
const MIN_BAR_PX = 6;
/** How finely the line is drawn, by the scale on screen: the closer in, the fewer days per point. */
const STEPS: readonly { fromPx: number; days: number; label: string; busiest: string }[] = [
  { fromPx: 10, days: 1, label: 'each day', busiest: 'day' },
  { fromPx: 5, days: 3, label: 'every 3 days', busiest: '3 days' },
  { fromPx: 0, days: 7, label: 'each week', busiest: 'week' },
];
const LINE_WIDTH_PX = 1.5;
const AREA_OPACITY = 0.45;
/** Room above and below the line inside a bar. */
const BAR_INSET_PX = 2;
const NOTE_GAP_PX = 8;
/** About as wide as "Dec 22": a date that would cross the today line, or a month name its label, is moved or dropped. */
const DATE_WIDTH_PX = 48;
const WEEK_LABEL_WIDTH_PX = 24;
const INDENT_PX = 20;
/** Center of a top-level row's icon; each level's tree line is one indent further in. */
const TREE_X_PX = 20;
const TREE_ELBOW_PX = 12;
const TREE_LINE = '1px solid color-mix(in srgb, var(--color-fg) 26%, var(--color-bg))';
const SELECTED_FILL = 'color-mix(in srgb, var(--color-bg) 88%, var(--color-fg) 12%)';
const META_STYLE = { fontSize: 'var(--font-size-xs)' };

const dayLabel = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

interface GanttRow {
  project: Project;
  depth: number;
  isLast: boolean;
  /** For each level above this row's own, whether that ancestor has siblings below, so its tree line passes through. */
  passing: readonly boolean[];
  hasChildren: boolean;
  span: FinishedSpan | null;
}

function ganttRows(shown: readonly Project[], projects: readonly Project[], nodes: readonly PlannerNode[], folded: ReadonlySet<string>): GanttRow[] {
  const visit = (parentId: string | null, depth: number, passing: readonly boolean[]): GanttRow[] => {
    const siblings = childrenOf(shown, parentId);
    return siblings.flatMap((project, index) => {
      const isLast = index === siblings.length - 1;
      const hasChildren = childrenOf(shown, project.id).length > 0;
      const row = { project, depth, isLast, passing, hasChildren, span: finishedSpan(nodes, subtreeIds(projects, project.id)) };
      return folded.has(project.id) ? [row] : [row, ...visit(project.id, depth + 1, depth === 0 ? [] : [...passing, !isLast])];
    });
  };
  return visit(null, 0, []);
}

/** The file-tree lines of a nested row, matching the list view's (.project-tree in global.css). */
function TreeLines({ depth, isLast, passing, height }: { depth: number; isLast: boolean; passing: readonly boolean[]; height: number }) {
  if (depth === 0) return null;
  const x = TREE_X_PX + (depth - 1) * INDENT_PX;
  return (
    <span aria-hidden>
      {passing.map((isPassing, level) => isPassing && <span key={level} className="absolute inset-y-0" style={{ left: TREE_X_PX + level * INDENT_PX, borderLeft: TREE_LINE }} />)}
      {!isLast && <span className="absolute inset-y-0" style={{ left: x, borderLeft: TREE_LINE }} />}
      <span className="absolute top-0" style={{ left: x, width: TREE_ELBOW_PX, height: height / 2, borderLeft: TREE_LINE, borderBottom: TREE_LINE, borderBottomLeftRadius: isLast ? 6 : 0 }} />
    </span>
  );
}

interface BarProps {
  span: FinishedSpan;
  color: string;
  label: string;
  height: number;
  isSelected: boolean;
  delayMs: number;
  /** The timeline's first day, its scale, and how many days each point of the line covers. */
  start: string;
  pxPerDay: number;
  stepDays: number;
  xOf: (day: string) => number;
  onSelect: () => void;
}

/** First finish to last, with a filled line of how much was finished along the way, scaled to the project's busiest step. */
function GanttBar({ span, color, label, height, isSelected, delayMs, start, pxPerDay, stepDays, xOf, onSelect }: BarProps) {
  const left = xOf(span.first);
  const width = Math.max(MIN_BAR_PX, xOf(addDays(span.last, 1)) - left);
  const steps = finishedPer(span, start, stepDays);
  const peak = Math.max(...steps.map(({ count }) => count));
  // One point per step, in its middle; the outer two sit on the bar's ends.
  const points = steps.map(({ from, count }, index) => ({
    x: index === 0 ? 0 : index === steps.length - 1 ? width : (from + stepDays / 2) * pxPerDay - left,
    y: height - BAR_INSET_PX - (count / peak) * (height - BAR_INSET_PX * 2),
  }));
  // A single step is a level line across the bar.
  const line = (points.length === 1 ? [points[0], { ...points[0], x: width }] : points).map(({ x, y }) => `${x},${y}`).join(' ');
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={label}
      title={label}
      className="gantt-bar absolute top-1/2 -translate-y-1/2 overflow-hidden transition-shadow duration-panel ease-panel"
      style={{
        animationDelay: `${delayMs}ms`,
        left, width, height,
        background: `color-mix(in srgb, ${color} 20%, transparent)`,
        boxShadow: `inset 0 0 0 1px ${isSelected ? 'var(--fg-full)' : `color-mix(in srgb, ${color} 60%, transparent)`}`,
      }}
    >
      <svg key={stepDays} aria-hidden width={width} height={height} className="gantt-note absolute inset-0">
        <path d={`M0,${height} L${line} L${width},${height} Z`} fill={color} fillOpacity={AREA_OPACITY} />
        <polyline points={line} fill="none" stroke={color} strokeWidth={LINE_WIDTH_PX} strokeLinejoin="round" />
      </svg>
    </button>
  );
}

interface ProjectGanttProps {
  projects: readonly Project[];
  /** The ones the current shelf shows. */
  shown: readonly Project[];
  nodes: readonly PlannerNode[];
  /** Rows here only to lead to a match are dimmed, as in the list view. */
  isMatch: (project: Project) => boolean;
  zoom: GanttZoom;
  onZoomChange: (zoom: GanttZoom) => void;
  renamingId: string | null;
  onRename: (project: Project, name: string | null) => void;
  onMenu: (event: React.MouseEvent, project: Project) => void;
}

/** The Projects tab as a timeline: the project tree on the left, and for each project a bar from its first finished task, event or routine to its last. */
export function ProjectGantt({ projects, shown, nodes, isMatch, zoom, onZoomChange, renamingId, onRename, onMenu }: ProjectGanttProps) {
  const prefersReducedMotion = useReducedMotion();
  /** The scale on screen; it eases to the chosen zoom's, and every position follows from it. */
  const [pxPerDay, setPxPerDay] = useState(PX_PER_DAY[zoom]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const scrollerRef = useRef<HTMLDivElement>(null);
  const cancelGlide = useSmoothWheelScroll(scrollerRef, false, 'x');
  /** While zooming: a point in time (in days from the start) and where in the view it stays put. */
  const anchorRef = useRef<{ day: number; viewX: number } | null>(null);
  const zoomAnimationRef = useRef<{ stop: () => void } | null>(null);
  const rows = useMemo(() => ganttRows(shown, projects, nodes, folded), [shown, projects, nodes, folded]);

  const today = todayKey();
  const earliest = rows.reduce((first, { span }) => (span && span.first < first ? span.first : first), addDays(today, -MIN_WEEKS * DAYS_IN_WEEK));
  const start = weekStartOf(earliest);
  const dayCount = daysBetween(start, today) + 1;
  const xOf = (day: string) => daysBetween(start, day) * pxPerDay;
  const todayX = (dayCount - 0.5) * pxPerDay;
  const trackWidth = dayCount * pxPerDay + TAIL_PX;
  const days = Array.from({ length: dayCount }, (_, index) => addDays(start, index));
  const monthStarts = days.filter((day) => day.endsWith('-01'));
  const mondays = days.filter((_, index) => index % DAYS_IN_WEEK === 0);
  const step = STEPS.find(({ fromPx }) => pxPerDay >= fromPx) ?? STEPS[STEPS.length - 1];
  const weeksClass = `transition-opacity duration-panel ease-panel ${pxPerDay >= WEEKS_FROM_PX ? 'opacity-100' : 'opacity-0'}`;

  // Braces matter: newer browsers return a promise from scrollTo, which an effect would take for its cleanup.
  const showToday = (behavior: ScrollBehavior) => { cancelGlide.current(); scrollerRef.current?.scrollTo({ left: scrollerRef.current.scrollWidth, behavior }); };
  // Today is the right end: start there, and return there when the range changes.
  useLayoutEffect(() => showToday('instant'), [start]);
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (anchor && scrollerRef.current) scrollerRef.current.scrollLeft = NAME_WIDTH_PX + anchor.day * pxPerDay - anchor.viewX;
  }, [pxPerDay]);
  useEffect(() => () => zoomAnimationRef.current?.stop(), []);

  /** Eases to the new scale around today when it is in view, else around the middle of what is. */
  function changeZoom(next: GanttZoom) {
    const scroller = scrollerRef.current;
    if (!scroller || next === zoom) return;
    cancelGlide.current();
    onZoomChange(next);
    const todayViewX = NAME_WIDTH_PX + todayX - scroller.scrollLeft;
    const isTodayShown = todayViewX >= NAME_WIDTH_PX && todayViewX <= scroller.clientWidth;
    const viewX = isTodayShown ? todayViewX : (NAME_WIDTH_PX + scroller.clientWidth) / 2;
    anchorRef.current = { day: (scroller.scrollLeft + viewX - NAME_WIDTH_PX) / pxPerDay, viewX };
    zoomAnimationRef.current?.stop();
    zoomAnimationRef.current = animate(pxPerDay, PX_PER_DAY[next], { duration: prefersReducedMotion ? 0 : ZOOM_SECONDS, ease: PANEL_EASE, onUpdate: setPxPerDay });
  }

  const toggleFold = (id: string) => setFolded((current) => (current.has(id) ? new Set([...current].filter((other) => other !== id)) : new Set([...current, id])));
  const toggleSelected = (id: string) => setSelectedId((current) => (current === id ? null : id));

  /** Right of the bar, or past the today line when the date would sit on top of it. */
  function noteX(span: FinishedSpan | null): number {
    if (!span) return todayX + NOTE_GAP_PX;
    const x = Math.max(xOf(span.first) + MIN_BAR_PX, xOf(addDays(span.last, 1))) + NOTE_GAP_PX;
    return x + DATE_WIDTH_PX > todayX ? Math.max(x, todayX + NOTE_GAP_PX) : x;
  }

  const selected = rows.find(({ project }) => project.id === selectedId);
  const selectedOpen = selected ? tally(nodes, (node) => node.projectId !== null && subtreeIds(projects, selected.project.id).has(node.projectId)).open : 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-end gap-2" style={{ fontSize: 'var(--font-size-sm)' }}>
        <button type="button" onClick={() => showToday(prefersReducedMotion ? 'instant' : 'smooth')} className="rounded-tab border border-border-subtle px-3 py-1 text-fg-muted transition-colors duration-panel ease-panel hover:text-fg-prominent">Today</button>
        <Segmented value={zoom} options={ZOOMS} onChange={changeZoom} />
      </div>

      <div ref={scrollerRef} className="no-scrollbar overflow-x-auto overscroll-x-contain rounded-[7px]" style={{ background: PANEL_BACKGROUND }}>
        <div className="relative min-w-full" style={{ width: NAME_WIDTH_PX + trackWidth }}>
          <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: NAME_WIDTH_PX }}>
            <div className={weeksClass}>
              {mondays.map((day) => <span key={day} className="absolute bottom-0 w-px bg-border-subtle opacity-60" style={{ left: xOf(day), top: HEADER_HEIGHT_PX }} />)}
            </div>
            {monthStarts.map((day) => <span key={day} className="absolute inset-y-0 w-px bg-border-subtle" style={{ left: xOf(day) }} />)}
            <span className="absolute bottom-0 z-[2] w-0.5 -translate-x-1/2 bg-fg-prominent" style={{ left: todayX, top: HEADER_HEIGHT_PX / 2 }} />
          </div>

          <div className="relative flex border-b border-border-subtle text-fg-muted" style={{ ...META_STYLE, height: HEADER_HEIGHT_PX }}>
            <div className="sticky left-0 z-[4] flex shrink-0 items-end border-r border-border-subtle px-3 pb-1.5" style={{ width: NAME_WIDTH_PX, background: PANEL_BACKGROUND }}>Project</div>
            <div className="relative flex-1">
              {monthStarts.filter((day) => xOf(day) + DATE_WIDTH_PX < todayX).map((day) => (
                <span key={day} className="absolute top-1.5 whitespace-nowrap font-medium text-fg-prominent" style={{ left: xOf(day) + 6 }}>
                  {new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: day === monthStarts[0] || day.slice(5, 7) === '01' ? 'numeric' : undefined })}
                </span>
              ))}
              <div className={weeksClass}>
                {mondays.filter((day) => xOf(day) + WEEK_LABEL_WIDTH_PX < todayX).map((day) => <span key={day} className="absolute bottom-1.5 tabular-nums" style={{ left: xOf(day) + 6 }}>{Number(day.slice(8))}</span>)}
              </div>
              <span className="absolute top-1 z-[3] -translate-x-1/2 rounded-full bg-fg px-2 font-semibold text-bg" style={{ left: todayX }}>Today</span>
            </div>
          </div>

          <GanttCursor scrollerRef={scrollerRef} start={start} dayCount={dayCount} pxPerDay={pxPerDay} nameWidth={NAME_WIDTH_PX} lineTop={HEADER_HEIGHT_PX / 2} />

          <AnimatePresence initial={false}>
          {rows.map(({ project, depth, isLast, passing, hasChildren, span }, index) => {
            const size = depth === 0 ? ROOT_SIZE : CHILD_SIZE;
            const isSelected = project.id === selectedId;
            const isFolded = folded.has(project.id);
            return (
              // Clipped, not hidden: a hidden overflow would make the row a scroller and unstick its name.
              <motion.div
                key={project.id}
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: size.row, opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={PANEL_TRANSITION}
                onContextMenu={(event) => onMenu(event, project)}
                className="relative flex overflow-clip"
              >
                {depth === 0 && index > 0 && <span aria-hidden className="absolute inset-x-0 top-0 z-[4] h-px bg-border-subtle" />}
                <div
                  className="sticky left-0 z-[3] flex shrink-0 items-center border-r border-border-subtle pr-1.5 transition-colors duration-panel ease-panel"
                  style={{ width: NAME_WIDTH_PX, paddingLeft: TREE_X_PX - ICON_SIZE.lg / 2 + depth * INDENT_PX, background: isSelected ? SELECTED_FILL : PANEL_BACKGROUND }}
                >
                  <TreeLines depth={depth} isLast={isLast} passing={passing} height={size.row} />
                  <div className={`flex h-full min-w-0 flex-1 items-center gap-2 ${isMatch(project) ? '' : 'opacity-60'}`}>
                    <span className="flex w-4 shrink-0 justify-center"><ProjectIcon project={project} projects={projects} size={depth === 0 ? ICON_SIZE.lg : ICON_SIZE.md} /></span>
                    {renamingId === project.id ? (
                      <RenameField name={project.name} onCommit={(name) => onRename(project, name)} />
                    ) : (
                      <button type="button" title={project.name} aria-pressed={isSelected} onClick={() => toggleSelected(project.id)} className={`h-full min-w-0 flex-1 truncate text-left text-fg-prominent ${depth === 0 ? 'font-medium' : ''}`}>{project.name}</button>
                    )}
                  </div>
                  {hasChildren && (
                    <button type="button" onClick={() => toggleFold(project.id)} aria-expanded={!isFolded} aria-label={`${isFolded ? 'Show' : 'Hide'} subprojects of ${project.name}`} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-fg-muted transition-colors duration-panel ease-panel hover:text-fg-prominent">
                      <CaretRight size={ICON_SIZE.xs} weight="bold" className={`transition-transform duration-panel ease-panel ${isFolded ? '' : 'rotate-90'}`} />
                    </button>
                  )}
                </div>
                <div className={`relative flex-1 transition-colors duration-panel ease-panel ${isSelected ? 'bg-border-subtle' : ''} ${isMatch(project) ? '' : 'opacity-60'}`}>
                  {span && (
                    <GanttBar
                      span={span}
                      color={projectColor(projects, project.id)}
                      label={`${project.name}: ${dayLabel(span.first)} to ${dayLabel(span.last)}, ${span.total} finished`}
                      height={size.bar}
                      isSelected={isSelected}
                      delayMs={Math.min(index, MAX_STAGGERED_ROWS) * STAGGER_MS}
                      start={start}
                      pxPerDay={pxPerDay}
                      stepDays={step.days}
                      xOf={xOf}
                      onSelect={() => toggleSelected(project.id)}
                    />
                  )}
                  <span className="gantt-note pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap tabular-nums text-fg-muted" style={{ ...META_STYLE, left: noteX(span) }}>
                    {span ? dayLabel(span.last) : 'Nothing finished yet'}
                  </span>
                </div>
              </motion.div>
            );
          })}
          </AnimatePresence>
        </div>
      </div>

      <div className={`${CARD_SURFACE_CLASS} flex min-h-[2.75rem] flex-wrap items-center gap-x-5 gap-y-1 px-3.5 py-2 text-fg-muted`} style={{ fontSize: 'var(--font-size-sm)' }}>
        <div key={selected?.project.id ?? 'key'} className="gantt-note flex flex-1 flex-wrap items-center gap-x-5 gap-y-1">
        {selected ? (
          <>
            <span className="flex items-center gap-2 font-medium text-fg-prominent"><ProjectIcon project={selected.project} projects={projects} size={ICON_SIZE.md} />{selected.project.name}</span>
            <span className="tabular-nums">{selected.span ? `${dayLabel(selected.span.first)} to ${dayLabel(selected.span.last)} · ${weeksLong(selected.span)} ${weeksLong(selected.span) === 1 ? 'week' : 'weeks'}` : 'Its bar appears once something is finished'}</span>
            <span className="ml-auto tabular-nums">{selected.span?.total ?? 0} finished · {selectedOpen} open</span>
          </>
        ) : (
          <span>Each bar runs from the first finished task, event or routine to the last, subprojects included. The line shows how many were finished {step.label}, scaled to that project’s busiest {step.busiest}.</span>
        )}
        </div>
      </div>
    </div>
  );
}
