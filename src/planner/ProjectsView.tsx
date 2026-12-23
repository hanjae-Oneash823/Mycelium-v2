import { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AnimatePresence, motion } from 'framer-motion';
import { TreeStructure } from '@phosphor-icons/react';
import type { EntityStatus, Project } from '../db/queries/planner/types';
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu';
import { ConfirmModal } from './ConfirmModal';
import { SectionHeader } from './DashboardView';
import { NewArcForm } from './NewArcForm';
import { COLLAPSE, PANEL_EASE } from './plannerMotion';
import { usePlannerStore } from './plannerStore';
import { dropZoneAt, planDrop, withAncestors, type ProjectDrop } from './projectDrop';
import { childrenOf, flattenTree, projectColor, projectPath, subtreeIds } from './projectTree';
import { ProjectGantt, type GanttZoom } from './ProjectGantt';
import { Segmented } from './Segmented';
import { ProjectTreeItem, type ProjectTreeContext } from './ProjectTreeItem';

type Confirm =
  | { kind: 'delete'; project: Project }
  | { kind: 'status'; project: Project; status: EntityStatus };

export type ProjectsLayout = 'list' | 'gantt';
const LAYOUTS: readonly { value: ProjectsLayout; label: string }[] = [{ value: 'list', label: 'List' }, { value: 'gantt', label: 'Gantt' }];

type Shelf = 'active' | 'done';
const SHELVES: readonly { id: Shelf; label: string; color: string; emptyText: string }[] = [
  { id: 'active', label: 'Active', color: 'var(--accent-status-dot)', emptyText: 'No active projects. Create one to start organizing.' },
  { id: 'done', label: 'Done', color: 'var(--bin-someday)', emptyText: 'Nothing finished yet.' },
];
/** Floor for a segment's share of the bar, so an empty one stays readable. */
const SEGMENT_MIN_WIDTH_PX = 88;
/** Swapping between the list and the timeline, or the timeline's shelves: one fades out, then the other in. */
const LAYOUT_FADE = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.16, ease: PANEL_EASE } } as const;
const NEW_CHILD_NAME = 'New subproject';

const isOnShelf = (project: Project, shelf: Shelf) => (project.status === 'active') === (shelf === 'active');

interface ProjectsViewProps {
  /** Held by PlannerView, which gives the Gantt the pane's full width. */
  layout: ProjectsLayout;
  onLayoutChange: (layout: ProjectsLayout) => void;
}

/** Planner tab for managing projects: one file tree of all of them, or the same tree against a timeline. In the list, a click opens a project in place, a drag re-nests or reorders it, a right-click has the rest. */
export function ProjectsView({ layout, onLayoutChange }: ProjectsViewProps) {
  const { projects, nodes, addProject, editProject, reorderProjects, setProjectStatus, removeProject, moveProject } = usePlannerStore(
    useShallow(({ projects, nodes, addProject, editProject, reorderProjects, setProjectStatus, removeProject, moveProject }) => ({ projects, nodes, addProject, editProject, reorderProjects, setProjectStatus, removeProject, moveProject })),
  );
  const [shelf, setShelf] = useState<Shelf>('active');
  const [zoom, setZoom] = useState<GanttZoom>('quarters');
  const [openId, setOpenId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; project: Project } | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [drop, setDrop] = useState<ProjectDrop | null>(null);
  const treeRef = useRef<HTMLUListElement>(null);

  const countOn = (on: Shelf) => projects.filter((project) => isOnShelf(project, on)).length;
  const isMatch = (project: Project) => isOnShelf(project, shelf);
  const shown = withAncestors(projects, isMatch);
  const roots = childrenOf(shown, null);
  const subprojectCount = (target: Project) => subtreeIds(projects, target.id).size - 1;

  /** Reactivating touches only this project (its finished subprojects stay finished); done or archived carries down, asking first when there is anything below. */
  function changeStatus(target: Project, status: EntityStatus) {
    if (status === 'active') void editProject(target.id, { status });
    else if (subprojectCount(target) === 0) void setProjectStatus(target.id, status);
    else setConfirm({ kind: 'status', project: target, status });
  }

  function runConfirm() {
    if (!confirm) return;
    if (confirm.kind === 'delete') void removeProject(confirm.project.id);
    else void setProjectStatus(confirm.project.id, confirm.status);
    setConfirm(null);
  }

  function rename(project: Project, name: string | null) {
    setRenamingId(null);
    const trimmed = name?.trim();
    if (trimmed && trimmed !== project.name) void editProject(project.id, { name: trimmed });
  }

  async function addChild(parent: Project) {
    const created = await addProject({ name: NEW_CHILD_NAME, parentId: parent.id });
    if (!created) return;
    setShelf('active');
    setRenamingId(created.id);
  }

  /** A project that only borrowed its color from its parent keeps it when it moves out to the top level. */
  async function nestUnder(project: Project, parentId: string | null) {
    if (project.parentId === parentId) return;
    if (parentId === null && !project.colorHex) await editProject(project.id, { colorHex: projectColor(projects, project.id) });
    await moveProject(project.id, parentId);
  }

  /** The row under the pointer and what a release there would do; null where it would change nothing. */
  function dropAt(project: Project, x: number, y: number): ProjectDrop | null {
    for (const row of treeRef.current?.querySelectorAll<HTMLElement>('[data-project-id]') ?? []) {
      const rect = row.getBoundingClientRect();
      const targetId = row.dataset.projectId;
      if (!targetId || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
      const found = { targetId, zone: dropZoneAt(y - rect.top, rect.height, childrenOf(shown, targetId).length > 0) };
      // The dragged row is under the pointer too: skip it, and anything else that can't take the drop.
      if (planDrop(projects, project.id, found)) return found;
    }
    return null;
  }

  function trackDrag(project: Project, x: number, y: number) {
    const found = dropAt(project, x, y);
    setDrop((current) => (current?.targetId === found?.targetId && current?.zone === found?.zone ? current : found));
  }

  async function finishDrag(project: Project) {
    const plan = drop && planDrop(projects, project.id, drop);
    setDrop(null);
    if (!plan) return;
    await nestUnder(project, plan.parentId);
    await reorderProjects(plan.orderedIds);
  }

  function menuItems(project: Project): ContextMenuItem[] {
    const inside = subtreeIds(projects, project.id);
    const destinations = flattenTree(projects).filter(({ project: other }) => other.status === 'active' && !inside.has(other.id) && other.id !== project.parentId);
    const statusItems: ContextMenuItem[] = project.status === 'active'
      ? [{ label: 'Mark done', onSelect: () => changeStatus(project, 'done') }, { label: 'Archive', onSelect: () => changeStatus(project, 'archived') }]
      : [{ label: 'Make active', onSelect: () => changeStatus(project, 'active') }];
    return [
      { label: 'Rename', onSelect: () => setRenamingId(project.id) },
      { label: 'Add subproject', onSelect: () => void addChild(project) },
      {
        label: 'Move to',
        submenu: [
          ...(project.parentId ? [{ label: 'Top level', onSelect: () => void nestUnder(project, null) }] : []),
          ...destinations.map(({ project: other, depth }) => ({ label: `${'\u00a0\u00a0'.repeat(depth)}${other.name}`, onSelect: () => void nestUnder(project, other.id) })),
        ],
      },
      ...statusItems,
      { label: 'Delete', danger: true, onSelect: () => setConfirm({ kind: 'delete', project }) },
    ];
  }

  const tree: ProjectTreeContext = {
    projects, shown, nodes, isMatch, openId, renamingId, drop,
    onToggle: (id) => setOpenId((current) => (current === id ? null : id)),
    onRename: rename,
    onMenu: (event, project) => { event.preventDefault(); setMenu({ x: event.clientX, y: event.clientY, project }); },
    onAddChild: (project) => void addChild(project),
    onDrag: trackDrag,
    onDragEnd: (project) => void finishDrag(project),
  };

  return (
    <section className="flex flex-col px-3.5">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <SectionHeader Icon={TreeStructure} title="Projects" count={countOn('active')} />
          <div style={{ fontSize: 'var(--font-size-sm)' }}><Segmented value={layout} options={LAYOUTS} onChange={onLayoutChange} /></div>
        </div>
        <button type="button" onClick={() => setIsAdding((value) => !value)} className="px-1 text-fg-muted transition-colors duration-panel ease-panel hover:text-fg-prominent" style={{ fontSize: 'var(--font-size-sm)' }}>+ New project</button>
      </div>

      <nav aria-label="Project status" className="sticky top-[var(--planner-header-h,0px)] z-20 flex gap-1 bg-bg pb-3 pt-1.5">
        {SHELVES.map(({ id, label, color }) => {
          const isCurrent = id === shelf;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={isCurrent}
              onClick={() => setShelf(id)}
              className={`flex h-6 items-center gap-1.5 truncate px-2 text-left transition-[flex-grow,opacity,background-color] duration-panel ease-panel first:rounded-l-[6px] last:rounded-r-[6px] ${isCurrent ? '' : 'opacity-[var(--bin-idle-opacity)] hover:opacity-90'}`}
              style={{
                flexGrow: projects.length === 0 ? 1 : countOn(id), flexShrink: 1, flexBasis: 0, minWidth: SEGMENT_MIN_WIDTH_PX, fontSize: 'var(--font-size-xs)',
                background: isCurrent ? color : `color-mix(in srgb, ${color} var(--bin-idle-tint), transparent)`,
                color: isCurrent ? 'var(--on-accent)' : `color-mix(in srgb, ${color} 75%, var(--color-fg))`,
              }}
            >
              <span className="font-semibold uppercase tracking-[0.14em]">{label}</span>
              <span className="tabular-nums opacity-70">{countOn(id)}</span>
            </button>
          );
        })}
      </nav>

      <AnimatePresence initial={false}>
        {isAdding && (
          <motion.div key="new-project" {...COLLAPSE}>
            <div className="pb-1.5">
              <NewArcForm onSave={(name, colorHex) => { void addProject({ name, colorHex }); setIsAdding(false); setShelf('active'); }} onCancel={() => setIsAdding(false)} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {roots.length === 0 && <p className="py-8 text-center text-fg-faint">{SHELVES.find(({ id }) => id === shelf)?.emptyText}</p>}
      <AnimatePresence mode="wait" initial={false}>
      <motion.div key={layout === 'list' ? 'list' : `gantt-${shelf}`} {...LAYOUT_FADE}>
      {layout === 'list' && (
        <ul ref={treeRef} className="project-tree flex flex-col gap-1.5">
          {roots.map((root) => <ProjectTreeItem key={root.id} project={root} tree={tree} />)}
        </ul>
      )}
      {layout === 'gantt' && roots.length > 0 && (
        <ProjectGantt projects={projects} shown={shown} nodes={nodes} isMatch={isMatch} zoom={zoom} onZoomChange={setZoom} renamingId={renamingId} onRename={rename} onMenu={tree.onMenu} />
      )}
      </motion.div>
      </AnimatePresence>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.project)} onClose={() => setMenu(null)} />}
      {confirm?.kind === 'delete' && (
        <ConfirmModal
          title="Delete project"
          body={`Deleting “${confirm.project.name}” moves its ${subprojectCount(confirm.project)} subproject(s), tasks and routines up to ${confirm.project.parentId ? `“${projectPath(projects, confirm.project.parentId)}”` : 'no project'}. This can't be undone.`}
          confirmLabel="Delete"
          isDanger
          onConfirm={runConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === 'status' && (
        <ConfirmModal
          title="Change project status"
          body={`Setting “${confirm.project.name}” to “${confirm.status}” also sets its ${subprojectCount(confirm.project)} subproject(s) to “${confirm.status}”.`}
          onConfirm={runConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}
    </section>
  );
}
