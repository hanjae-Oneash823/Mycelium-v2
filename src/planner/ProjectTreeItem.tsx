import { useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AnimatePresence, motion } from 'framer-motion';
import { PushPin } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import type { PlannerNode, Project } from '../db/queries/planner/types';
import { agoLabel, latestCompletion, tally } from './arcDerived';
import { IconPicker } from './IconPicker';
import { ColorDots } from './NewArcForm';
import { ProjectIcon, defaultProjectIcon } from './plannerIcons';
import { COLLAPSE } from './plannerMotion';
import { CARD_DRAG_BACKGROUND, CARD_SURFACE_CLASS } from './plannerStyles';
import { usePlannerStore } from './plannerStore';
import type { ProjectDrop } from './projectDrop';
import { ProjectInlineDetail } from './ProjectInlineDetail';
import { childrenOf, projectColor, subtreeIds } from './projectTree';
import { RenameField } from './RenameField';

const META_STYLE = { fontSize: 'var(--font-size-xs)' };
/** Untouched for this long, a project's name fades to the muted tone. */
const STALE_MS = 42 * 86_400_000;
const DRAG_LIFT = { zIndex: 50, opacity: 0.7, backgroundColor: CARD_DRAG_BACKGROUND, borderRadius: 7, boxShadow: '0 10px 28px rgba(0,0,0,0.45)' };

/** What every row of the tree shares; passed down unchanged as the tree recurses. */
export interface ProjectTreeContext {
  /** Everything, for colors and counts. */
  projects: readonly Project[];
  /** The ones this tab shows. */
  shown: readonly Project[];
  nodes: readonly PlannerNode[];
  /** Rows here only to lead to a match (a finished parent of an active project) are dimmed. */
  isMatch: (project: Project) => boolean;
  openId: string | null;
  renamingId: string | null;
  drop: ProjectDrop | null;
  onToggle: (id: string) => void;
  /** `name` is null when the rename was cancelled. */
  onRename: (project: Project, name: string | null) => void;
  onMenu: (event: React.MouseEvent, project: Project) => void;
  onAddChild: (project: Project) => void;
  onDrag: (project: Project, x: number, y: number) => void;
  onDragEnd: (project: Project) => void;
}

/** One project and, recursively, everything under it. The file-tree lines are CSS (.project-tree in global.css), so any depth works. */
export function ProjectTreeItem({ project, tree }: { project: Project; tree: ProjectTreeContext }) {
  const { editProject, pinProject } = usePlannerStore(
    useShallow(({ editProject, pinProject }) => ({ editProject, pinProject })),
  );
  const { projects, nodes, drop } = tree;
  /** Releasing a drag also fires a click; that one must not open the row. */
  const didDrag = useRef(false);

  const isRoot = project.parentId === null;
  const isOpen = tree.openId === project.id;
  const children = childrenOf(tree.shown, project.id);
  const ids = subtreeIds(projects, project.id);
  const color = projectColor(projects, project.id);
  const openCount = tally(nodes, (node) => node.projectId === project.id).open;
  const lastDone = latestCompletion(nodes, (node) => node.projectId !== null && ids.has(node.projectId));
  const now = new Date();
  const isStale = openCount === 0 && (lastDone === null || now.getTime() - Date.parse(lastDone) > STALE_MS);
  const zone = drop?.targetId === project.id ? drop.zone : null;

  return (
    <motion.li
      drag={tree.renamingId === null}
      dragSnapToOrigin
      dragMomentum={false}
      dragElastic={0.15}
      whileDrag={DRAG_LIFT}
      onDragStart={() => { didDrag.current = true; }}
      onDrag={(event) => tree.onDrag(project, (event as PointerEvent).clientX, (event as PointerEvent).clientY)}
      onDragEnd={() => {
        tree.onDragEnd(project);
        window.setTimeout(() => { didDrag.current = false; }, 0);
      }}
      className={isRoot ? `${CARD_SURFACE_CLASS} py-1` : 'project-tree-child'}
    >
      <div
        data-project-id={project.id}
        onContextMenu={(event) => tree.onMenu(event, project)}
        className={`relative mx-1 flex cursor-grab items-center gap-2.5 rounded-[6px] pl-2.5 pr-1.5 transition-colors duration-panel ease-panel ${isRoot ? 'h-10' : 'h-8'} ${isOpen ? 'bg-border-subtle' : 'hover:bg-border-subtle'} ${tree.isMatch(project) ? '' : 'opacity-60'}`}
        style={zone === 'inside' ? { boxShadow: `inset 0 0 0 2px ${color}` } : undefined}
      >
        {(zone === 'before' || zone === 'after') && (
          <span aria-hidden className={`pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded-full ${zone === 'before' ? '-top-px' : '-bottom-px'}`} style={{ background: color }} />
        )}
        <span className="flex h-7 w-5 shrink-0 items-center justify-center">
          {isOpen
            ? <IconPicker value={project.icon} color={color} fallback={defaultProjectIcon(project)} onChange={(icon) => void editProject(project.id, { icon })} />
            : <ProjectIcon project={project} projects={projects} size={isRoot ? ICON_SIZE.lg : ICON_SIZE.md} />}
        </span>
        {tree.renamingId === project.id ? (
          <RenameField name={project.name} onCommit={(name) => tree.onRename(project, name)} />
        ) : (
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() => { if (!didDrag.current) tree.onToggle(project.id); }}
            className={`flex h-full min-w-0 flex-1 cursor-[inherit] items-center gap-3 text-left ${isRoot ? 'font-medium' : ''}`}
          >
            <span className={`min-w-0 flex-1 truncate ${isStale ? 'text-fg-muted' : 'text-fg-prominent'}`}>{project.name}</span>
            {project.status === 'archived' && <span className="shrink-0 text-fg-faint" style={META_STYLE}>archived</span>}
            {openCount > 0 && <span className="shrink-0 tabular-nums text-fg-prominent" style={META_STYLE}>{openCount} open</span>}
            <span className="w-24 shrink-0 text-right tabular-nums text-fg-faint" style={META_STYLE} title="Last finished task">{lastDone ? agoLabel(lastDone, now) : ''}</span>
          </button>
        )}
        {isOpen && <ColorDots isCollapsible value={color} onChange={(colorHex) => void editProject(project.id, { colorHex })} />}
        <button
          type="button"
          onClick={() => { if (!didDrag.current) void pinProject(project.id, !project.isPinned); }}
          aria-pressed={project.isPinned}
          aria-label={project.isPinned ? `Unpin ${project.name}` : `Pin ${project.name}`}
          title={project.isPinned ? 'Unpin' : 'Pin to the sidebar and Pinned Projects'}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] transition-colors duration-panel ease-panel hover:bg-border-subtle ${project.isPinned ? '' : 'text-fg-faint opacity-40 hover:opacity-100 focus-visible:opacity-100'}`}
          style={project.isPinned ? { color } : undefined}
        >
          <PushPin size={ICON_SIZE.sm} weight={project.isPinned ? 'fill' : 'bold'} />
        </button>
      </div>

      {/* The trunk carries the tree line past an open project's details, down to its subprojects. */}
      <div className={`cursor-default ${children.length > 0 && isOpen ? 'project-tree-trunk' : ''}`} onPointerDown={(event) => event.stopPropagation()}>
        <AnimatePresence initial={false}>
          {isOpen && (
            <motion.div key="detail" {...COLLAPSE} className="pl-12">
              <ProjectInlineDetail project={project} ids={ids} nodes={nodes} color={color} onAddChild={() => tree.onAddChild(project)} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {children.length > 0 && (
        <ul className="project-tree-children">
          {children.map((child) => <ProjectTreeItem key={child.id} project={child} tree={tree} />)}
        </ul>
      )}
    </motion.li>
  );
}
