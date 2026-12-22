import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CaretDown, CaretRight } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import type { PlannerNode, Project } from '../db/queries/planner/types';
import { tally } from './arcDerived';
import { todayKey } from './nodeDerived';
import { ProjectIcon } from './plannerIcons';
import { CARD_SURFACE_CLASS, PANEL_BACKGROUND } from './plannerStyles';
import { daysBetween, finishedSpan, weeksLong, type FinishedSpan } from './finishedSpan';
import { childrenOf, projectColor, subtreeIds } from './projectTree';
import { RenameField } from './RenameField';
import { addDays, weekStartOf } from './routineWeek';
import { Segmented } from './Segmented';

type Zoom = 'quarters' | 'months' | 'weeks';
const ZOOMS: readonly { value: Zoom; label: string }[] = [
  { value: 'quarters', label: 'Quarters' },
  { value: 'months', label: 'Months' },
  { value: 'weeks', label: 'Weeks' },
];
const PX_PER_DAY: Record<Zoom, number> = { quarters: 2.7, months: 7, weeks: 14 };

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
const MIN_COLUMN_PX = 2;
/** Between a bar's edge and the columns inside it. */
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
  xOf: (day: string) => number;
  onSelect: () => void;
}

/** First finished task to last, with a column for each week's finished tasks, scaled to the project's busiest week. */
function GanttBar({ span, color, label, height, isSelected, xOf, onSelect }: BarProps) {
  const left = xOf(span.first);
  const width = Math.max(MIN_BAR_PX, xOf(addDays(span.last, 1)) - left);
  const innerWidth = width - BAR_INSET_PX * 2;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={label}
      title={label}
      className="absolute top-1/2 -translate-y-1/2 overflow-hidden rounded-[5px]"
      style={{
        left, width, height,
        background: `color-mix(in srgb, ${color} 20%, transparent)`,
        boxShadow: `inset 0 0 0 1px ${isSelected ? 'var(--fg-full)' : `color-mix(in srgb, ${color} 60%, transparent)`}`,
      }}
    >
      {span.weeks.map(({ weekStart, count }) => {
        const from = Math.max(0, xOf(weekStart) - left - BAR_INSET_PX);
        const to = Math.min(innerWidth, xOf(addDays(weekStart, DAYS_IN_WEEK)) - left - BAR_INSET_PX - 1);
        return (
          <span
            key={weekStart}
            aria-hidden
            className="absolute rounded-[1px]"
            style={{ left: BAR_INSET_PX + from, width: Math.max(MIN_COLUMN_PX, to - from), bottom: BAR_INSET_PX, height: `${(count / span.peak) * (100 - (BAR_INSET_PX * 200) / height)}%`, background: color }}
          />
        );
      })}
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
  renamingId: string | null;
  onRename: (project: Project, name: string | null) => void;
  onMenu: (event: React.MouseEvent, project: Project) => void;
}

/** The Projects tab as a timeline: the project tree on the left, and for each project a bar from its first finished task to its last. */
export function ProjectGantt({ projects, shown, nodes, isMatch, renamingId, onRename, onMenu }: ProjectGanttProps) {
  const [zoom, setZoom] = useState<Zoom>('quarters');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const scrollerRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => ganttRows(shown, projects, nodes, folded), [shown, projects, nodes, folded]);

  const today = todayKey();
  const earliest = rows.reduce((first, { span }) => (span && span.first < first ? span.first : first), addDays(today, -MIN_WEEKS * DAYS_IN_WEEK));
  const start = weekStartOf(earliest);
  const dayCount = daysBetween(start, today) + 1;
  const pxPerDay = PX_PER_DAY[zoom];
  const xOf = (day: string) => daysBetween(start, day) * pxPerDay;
  const todayX = (dayCount - 0.5) * pxPerDay;
  const trackWidth = dayCount * pxPerDay + TAIL_PX;
  const days = Array.from({ length: dayCount }, (_, index) => addDays(start, index));
  const monthStarts = days.filter((day) => day.endsWith('-01'));
  const mondays = zoom === 'quarters' ? [] : days.filter((_, index) => index % DAYS_IN_WEEK === 0);

  // Braces matter: newer browsers return a promise from scrollTo, which an effect would take for its cleanup.
  const showToday = () => { scrollerRef.current?.scrollTo({ left: scrollerRef.current.scrollWidth }); };
  // Today is the right end: start there, and return there when the scale or the range changes.
  useLayoutEffect(showToday, [zoom, start]);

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
        <button type="button" onClick={showToday} className="rounded-tab border border-border-subtle px-3 py-1 text-fg-muted transition-colors duration-panel ease-panel hover:text-fg-prominent">Today</button>
        <Segmented value={zoom} options={ZOOMS} onChange={setZoom} className="w-56" />
      </div>

      <div ref={scrollerRef} className="overflow-x-auto overscroll-x-contain rounded-[7px]" style={{ background: PANEL_BACKGROUND }}>
        <div className="relative min-w-full" style={{ width: NAME_WIDTH_PX + trackWidth }}>
          <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: NAME_WIDTH_PX }}>
            {mondays.map((day) => <span key={day} className="absolute bottom-0 w-px bg-border-subtle opacity-60" style={{ left: xOf(day), top: HEADER_HEIGHT_PX }} />)}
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
              {mondays.filter((day) => xOf(day) + WEEK_LABEL_WIDTH_PX < todayX).map((day) => <span key={day} className="absolute bottom-1.5 tabular-nums" style={{ left: xOf(day) + 6 }}>{Number(day.slice(8))}</span>)}
              <span className="absolute top-1 z-[3] -translate-x-1/2 rounded-full bg-fg px-2 font-semibold text-bg" style={{ left: todayX }}>Today</span>
            </div>
          </div>

          {rows.map(({ project, depth, isLast, passing, hasChildren, span }, index) => {
            const size = depth === 0 ? ROOT_SIZE : CHILD_SIZE;
            const isSelected = project.id === selectedId;
            const isFolded = folded.has(project.id);
            const Caret = isFolded ? CaretRight : CaretDown;
            return (
              <div
                key={project.id}
                onContextMenu={(event) => onMenu(event, project)}
                className="relative flex"
                style={{ height: size.row }}
              >
                {depth === 0 && index > 0 && <span aria-hidden className="absolute inset-x-0 top-0 z-[4] h-px bg-border-subtle" />}
                <div
                  className="sticky left-0 z-[3] flex shrink-0 items-center border-r border-border-subtle pr-1.5"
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
                      <Caret size={ICON_SIZE.xs} weight="bold" />
                    </button>
                  )}
                </div>
                <div className={`relative flex-1 ${isSelected ? 'bg-border-subtle' : ''} ${isMatch(project) ? '' : 'opacity-60'}`}>
                  {span && (
                    <GanttBar
                      span={span}
                      color={projectColor(projects, project.id)}
                      label={`${project.name}: ${dayLabel(span.first)} to ${dayLabel(span.last)}, ${span.total} finished`}
                      height={size.bar}
                      isSelected={isSelected}
                      xOf={xOf}
                      onSelect={() => toggleSelected(project.id)}
                    />
                  )}
                  <span className="pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap tabular-nums text-fg-muted" style={{ ...META_STYLE, left: noteX(span) }}>
                    {span ? dayLabel(span.last) : 'Nothing finished yet'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className={`${CARD_SURFACE_CLASS} flex min-h-[2.75rem] flex-wrap items-center gap-x-5 gap-y-1 px-3.5 py-2 text-fg-muted`} style={{ fontSize: 'var(--font-size-sm)' }}>
        {selected ? (
          <>
            <span className="flex items-center gap-2 font-medium text-fg-prominent"><ProjectIcon project={selected.project} projects={projects} size={ICON_SIZE.md} />{selected.project.name}</span>
            <span className="tabular-nums">{selected.span ? `${dayLabel(selected.span.first)} to ${dayLabel(selected.span.last)} · ${weeksLong(selected.span)} ${weeksLong(selected.span) === 1 ? 'week' : 'weeks'}` : 'Its bar appears once a task is finished'}</span>
            <span className="ml-auto tabular-nums">{selected.span?.total ?? 0} finished · {selectedOpen} open</span>
          </>
        ) : (
          <span>Each bar runs from the first finished task to the last, subprojects included. Columns show tasks finished each week, scaled to that project’s busiest week.</span>
        )}
      </div>
    </div>
  );
}
