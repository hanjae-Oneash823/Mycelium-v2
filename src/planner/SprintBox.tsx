import { themedInk } from '../design/themedInk';
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, PersonSimpleRun } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { ContextMenu } from '../ui/ContextMenu';
import type { Project } from '../db/queries/planner/types';
import { usePlannerStore } from './plannerStore';
import { PlannerSelect, type SelectGroup } from './PlannerSelect';
import { CARD_DRAG_BACKGROUND, CARD_SURFACE_CLASS, FIELD_CLASS, TWO_UP_GRID_STYLE } from './plannerStyles';
import { SPRINT_SOFT_LIMIT, pinnedProjects } from './sprintDerived';
import { flattenTree, projectColor, projectPath, subtreeIds } from './projectTree';
import { sprintAgeDays, sprintOpenTrend } from './sprintTrend';
import { Sparkline } from './Sparkline';
import { todayKey } from './nodeDerived';

/** How long the unpin celebration plays before the project is actually unpinned and its card collapses. */
const END_CELEBRATION_MS = 750;

/** `ids` with `id` moved to position `index`. */
const moveTo = (ids: readonly string[], id: string, index: number): string[] => {
  const rest = ids.filter((candidate) => candidate !== id);
  return [...rest.slice(0, index), id, ...rest.slice(index)];
};

interface SprintBoxProps {
  /** Called when a card's name is clicked, to start typing a task into that project. */
  onPick: (project: Project) => void;
}

/** The dashboard's box of sprints, which are the pinned projects: hand-ranked, with progress. Click a name to add a task to it. */
export function SprintBox({ onPick }: SprintBoxProps) {
  const { nodes, projects, addProject, editProject, pinProject, setProjectStatus, reorderPinned } = usePlannerStore(
    useShallow(({ nodes, projects, addProject, editProject, pinProject, setProjectStatus, reorderPinned }) => ({ nodes, projects, addProject, editProject, pinProject, setProjectStatus, reorderPinned })),
  );
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState('');
  const [scope, setScope] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; sprint: Project } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; draft: string } | null>(null);
  const [endingId, setEndingId] = useState<string | null>(null);
  const endTimer = useRef<number | undefined>(undefined);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => () => window.clearTimeout(endTimer.current), []);

  const active = pinnedProjects(projects);
  const today = todayKey();
  const activeKey = active.map((sprint) => sprint.id).join();
  /** The ranking as shown: updated as soon as a card is dropped, and the saved order otherwise. */
  const [order, setOrder] = useState<string[]>(() => active.map((sprint) => sprint.id));
  useEffect(() => setOrder(activeKey ? activeKey.split(',') : []), [activeKey]);
  const shown = [...order.filter((id) => active.some((sprint) => sprint.id === id)), ...active.map((sprint) => sprint.id).filter((id) => !order.includes(id))];
  /** Drops the dragged card onto the slot of whichever other card is under the pointer. */
  const dropAt = (draggedId: string, point: { x: number; y: number }) => {
    const target = document
      .elementsFromPoint(point.x - window.scrollX, point.y - window.scrollY)
      .map((element) => element.closest<HTMLElement>('[data-sprint-id]')?.dataset.sprintId)
      .find((id) => id && id !== draggedId);
    if (!target) return;
    const next = moveTo(shown, draggedId, shown.indexOf(target));
    setOrder(next);
    void reorderPinned(next);
  };
  /** Where the project sits: its parent's path, or nothing at the top level. */
  const scopeLabel = (sprint: Project) => (sprint.parentId ? projectPath(projects, sprint.parentId) : null);

  /** Top level, then every active project in tree order, indented by depth. */
  const scopeGroups: SelectGroup[] = [{
    options: [
      { value: '', label: 'Top level' },
      // Flatten before filtering, so an active project under a finished one is still offered.
      ...flattenTree(projects)
        .filter(({ project }) => project.status === 'active')
        .map(({ project, depth }) => ({ value: project.id, label: `${'\u00a0\u00a0'.repeat(depth)}${project.name}` })),
    ],
  }];

  function commitRename(sprint: Project) {
    const name = renaming?.draft.trim();
    setRenaming(null);
    if (name && name !== sprint.name) void editProject(sprint.id, { name });
  }

  /** Fills the bar and pops a check in place of the runner, then runs `finish` so the card collapses away. */
  function celebrate(sprint: Project, finish: () => void) {
    if (endingId) return;
    if (shouldReduceMotion) {
      finish();
      return;
    }
    setEndingId(sprint.id);
    endTimer.current = window.setTimeout(() => {
      finish();
      setEndingId(null);
    }, END_CELEBRATION_MS);
  }
  const unpin = (sprint: Project) => celebrate(sprint, () => void pinProject(sprint.id, false));
  const markDone = (sprint: Project) => celebrate(sprint, () => {
    void setProjectStatus(sprint.id, 'done').then(() => pinProject(sprint.id, false));
  });

  function create() {
    const trimmed = name.trim();
    if (!trimmed) return;
    void addProject({ name: trimmed, parentId: scope || null, isPinned: true });
    setName('');
    setScope('');
    setIsAdding(false);
  }

  return (
    <section data-keep-selection className="flex flex-col gap-1.5 px-3.5 pt-3.5">
      <header className="flex items-center gap-2 px-1 pb-1">
        <PersonSimpleRun size={ICON_SIZE.lg} weight="bold" className="text-fg-prominent" />
        <h3 className="font-semibold text-fg-prominent" style={{ fontSize: 'var(--font-size-md)' }}>Pinned Projects</h3>
        <span className="text-fg-faint tabular-nums" style={{ fontSize: 'var(--font-size-sm)' }}>({active.length})</span>
        <button
          type="button"
          onClick={() => setIsAdding((value) => !value)}
          className="ml-auto text-fg-muted transition-colors duration-panel ease-panel hover:text-fg-prominent"
          style={{ fontSize: 'var(--font-size-sm)' }}
        >
          + New pinned project
        </button>
      </header>

      {active.length > SPRINT_SOFT_LIMIT && (
        <p role="status" className="px-1 text-accent-warning" style={{ fontSize: 'var(--font-size-sm)' }}>
          {active.length} projects pinned. Past {SPRINT_SOFT_LIMIT}, none of them stands out; consider unpinning some.
        </p>
      )}

      {isAdding && (
        <div className="flex flex-wrap items-center gap-2 pb-1">
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') create();
              if (event.key === 'Escape') setIsAdding(false);
            }}
            placeholder="New pinned project, then Enter"
            aria-label="Project name"
            className={`${FIELD_CLASS} min-w-[160px] flex-1`}
          />
          <PlannerSelect value={scope} onChange={setScope} groups={scopeGroups} ariaLabel="Parent project" className="min-w-[140px]" />
        </div>
      )}

      {active.length === 0 && !isAdding && <p className="px-1 py-3 text-center text-fg-faint">Nothing pinned. Add a project here, or pin an existing one, to keep it in front of you.</p>}

      <div className="grid gap-1.5" style={TWO_UP_GRID_STYLE}>
      <AnimatePresence initial={false} mode="popLayout">
        {shown.map((id) => {
          const sprint = active.find((candidate) => candidate.id === id);
          if (!sprint) return null;
          const color = projectColor(projects, sprint.id);
          const scopeName = scopeLabel(sprint);
          const isEnding = endingId === sprint.id;
          return (
            <motion.div
              key={sprint.id}
              data-sprint-id={sprint.id}
              layout="position"
              drag
              dragSnapToOrigin
              dragElastic={0.2}
              onDragEnd={(_, info) => dropAt(sprint.id, info.point)}
              onContextMenu={(event: React.MouseEvent) => {
                event.preventDefault();
                setMenu({ x: event.clientX, y: event.clientY, sprint });
              }}
              whileDrag={{ scale: 1.03, zIndex: 10, backgroundColor: CARD_DRAG_BACKGROUND, cursor: 'grabbing' }}
              exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.28, ease: 'easeIn' } }}
              className={`cursor-grab overflow-hidden ${CARD_SURFACE_CLASS}`}
            >
              <div
                className="group relative flex h-full flex-col gap-1.5 rounded-[6px] px-3 py-2.5 transition-colors duration-panel ease-panel hover:bg-border-subtle"
                style={isEnding ? { background: `color-mix(in srgb, ${color} 18%, transparent)` } : undefined}
              >
                <div className="flex min-w-0 flex-col gap-0.5 leading-tight">
                  {renaming?.id === sprint.id ? (
                    <input
                      autoFocus
                      value={renaming.draft}
                      onFocus={(event) => event.target.select()}
                      onChange={(event) => setRenaming({ id: sprint.id, draft: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') commitRename(sprint);
                        if (event.key === 'Escape') setRenaming(null);
                      }}
                      onBlur={() => commitRename(sprint)}
                      onPointerDown={(event) => event.stopPropagation()}
                      aria-label="Project name"
                      className="min-w-0 border border-border-strong bg-bg-packet px-1.5 py-0 font-medium text-fg-prominent outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onPick(sprint)}
                      title="Add a task to this project"
                      className="min-w-0 max-w-full self-start truncate text-left font-medium text-fg-prominent hover:underline"
                      style={{ color: themedInk(color) }}
                    >
                      {sprint.name}
                    </button>
                  )}
                  <span className="min-w-0 truncate text-fg-faint" style={{ fontSize: 'var(--font-size-xs)' }}>{scopeName ?? 'Top level'}</span>
                </div>
                {isEnding ? (
                  <span aria-hidden className="relative flex h-5 w-full items-center justify-center" style={{ color: themedInk(color) }}>
                    <motion.span initial={{ scale: 0, rotate: -40 }} animate={{ scale: [0, 1.4, 1], rotate: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }} className="inline-flex">
                      <Check size={ICON_SIZE.lg} weight="bold" />
                    </motion.span>
                    <motion.span
                      className="pointer-events-none absolute h-6 w-6 rounded-full border-2"
                      style={{ borderColor: color }}
                      initial={{ scale: 0.6, opacity: 0.8 }}
                      animate={{ scale: 1.8, opacity: 0 }}
                      transition={{ duration: 0.6, ease: 'easeOut' }}
                    />
                  </span>
                ) : (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 basis-[70%]">
                    <Sparkline series={[{ values: sprintOpenTrend(nodes, sprint, subtreeIds(projects, sprint.id), today), color }]} height={20} label={`Open tasks per day in ${sprint.name}`} />
                  </div>
                  <span className="shrink-0 bg-[#d4d4d4] px-1 py-px font-medium leading-tight text-black tabular-nums" style={{ fontSize: 'var(--font-size-xs)' }}>day {sprintAgeDays(sprint, today)}</span>
                </div>
                )}
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
      </div>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} items={[
            { label: 'Rename', onSelect: () => setRenaming({ id: menu.sprint.id, draft: menu.sprint.name }) },
            { label: 'Unpin', onSelect: () => unpin(menu.sprint) },
            { label: 'Mark done', onSelect: () => markDone(menu.sprint) },
          ]} onClose={() => setMenu(null)} />
      )}
    </section>
  );
}
