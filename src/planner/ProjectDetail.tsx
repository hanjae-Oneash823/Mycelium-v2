import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CaretRight, PushPin } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import type { EntityStatus, PlannerNode, Project } from '../db/queries/planner/types';
import type { ProjectPatch } from '../db/queries/planner/structure';
import { agoLabel, latestCompletion } from './arcDerived';
import { ProjectAnalytics } from './ProjectAnalytics';
import { IconPicker } from './IconPicker';
import { ColorDots, GHOST_BUTTON } from './NewArcForm';
import { ProjectRow } from './ProjectRow';
import { Panel } from './Panel';
import { COLLAPSE, LIST_ITEM, PANEL_TRANSITION } from './plannerMotion';
import { StatusSelect } from './StatusSelect';
import { FIELD_CLASS } from './plannerStyles';
import { defaultProjectIcon } from './plannerIcons';
import { ancestry, childrenOf, flattenTree, projectColor, subtreeIds } from './projectTree';

interface ProjectDetailProps {
  project: Project;
  projects: readonly Project[];
  nodes: readonly PlannerNode[];
  /** Opens another project (a parent from the breadcrumb or a subproject) in this pane. */
  onOpen: (id: string) => void;
  onEdit: (project: Project, patch: ProjectPatch) => void;
  onStatus: (project: Project, status: EntityStatus) => void;
  onPin: (project: Project, isPinned: boolean) => void;
  onDelete: (project: Project) => void;
  onAddChild: (name: string) => void;
  /** Re-nests the project under another one, or at the top level for null. */
  onMove: (project: Project, parentId: string | null) => void;
}

/** Each block of the detail pane rises into place a beat after the one above it. */
const STAGGER_S = 0.06;
const rise = (index: number) => ({ initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, transition: { ...PANEL_TRANSITION, delay: index * STAGGER_S } });

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The open project: where it sits, editable identity, status and pin, task numbers (subprojects included) and its subprojects. */
export function ProjectDetail({ project, projects, nodes, onOpen, onEdit, onStatus, onPin, onDelete, onAddChild, onMove }: ProjectDetailProps) {
  const [nameDraft, setNameDraft] = useState(project.name);
  const [descDraft, setDescDraft] = useState(project.description);
  const [isAddingChild, setIsAddingChild] = useState(false);
  const [childDraft, setChildDraft] = useState('');
  const descRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setNameDraft(project.name); setDescDraft(project.description); }, [project.id, project.name, project.description]);

  // Grow the description to its text so there is no empty row under a short one.
  useEffect(() => {
    const field = descRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [descDraft]);

  const color = projectColor(projects, project.id);
  const parents = ancestry(projects, project.id).slice(1).reverse();
  const children = [...childrenOf(projects, project.id)].sort((a, b) => Number(a.status !== 'active') - Number(b.status !== 'active'));
  const ids = useMemo(() => subtreeIds(projects, project.id), [projects, project.id]);

  const now = new Date();
  const startedLine = `Started ${new Date(project.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} · ${agoLabel(project.createdAt, now)}`;
  const lastDone = latestCompletion(nodes, (node) => node.projectId !== null && ids.has(node.projectId));
  const activeChildren = children.filter((child) => child.status === 'active').length;
  const pinnedInside = projects.filter((other) => other.id !== project.id && ids.has(other.id) && other.isPinned && other.status === 'active').length;
  const activityLine = [
    plural(activeChildren, 'active subproject'),
    `${pinnedInside} pinned`,
    lastDone ? `last task finished ${agoLabel(lastDone, now)}` : 'no tasks finished yet',
  ].join(' · ');

  function commitName() {
    const name = nameDraft.trim();
    if (!name) setNameDraft(project.name);
    else if (name !== project.name) onEdit(project, { name });
  }

  function createChild() {
    const name = childDraft.trim();
    if (name) onAddChild(name);
    setChildDraft('');
    setIsAddingChild(false);
  }

  return (
    <div className="flex flex-col gap-5">
      <motion.div {...rise(0)} className="relative z-10 flex flex-col gap-4 px-4 pt-1">
        {parents.length > 0 && (
          <nav aria-label="Parent projects" className="-mb-2 flex flex-wrap items-center gap-1 text-fg-faint" style={{ fontSize: 'var(--font-size-sm)' }}>
            {parents.map((parent) => (
              <span key={parent.id} className="flex items-center gap-1">
                <button type="button" onClick={() => onOpen(parent.id)} className="transition-colors duration-panel ease-panel hover:text-fg-prominent">{parent.name}</button>
                <CaretRight size={ICON_SIZE.xs} />
              </span>
            ))}
          </nav>
        )}
        {/* Roomy under the name, tight under the info lines: the -mb trims the box's own gap before the description. */}
        <div className="-mb-3 flex flex-col gap-3.5">
          <div className="flex items-center gap-3">
            <IconPicker value={project.icon} color={color} fallback={defaultProjectIcon(project)} onChange={(icon) => onEdit(project, { icon })} />
            <input
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              onBlur={commitName}
              onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
              aria-label="Project name"
              className="min-w-0 flex-1 bg-transparent font-semibold text-fg-prominent outline-none"
              style={{ fontSize: 'var(--font-size-2xl)', lineHeight: 1.2 }}
            />
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onPin(project, !project.isPinned)}
                aria-pressed={project.isPinned}
                title={project.isPinned ? 'Pinned: in the sidebar and Pinned Projects. Click to unpin.' : 'Pin to the sidebar and Pinned Projects'}
                className={`flex h-7 w-7 items-center justify-center rounded-tab transition-colors duration-panel ease-panel hover:bg-border-subtle ${project.isPinned ? '' : 'text-fg-faint hover:text-fg-prominent'}`}
                style={project.isPinned ? { color } : undefined}
              >
                <PushPin size={ICON_SIZE.md} weight={project.isPinned ? 'fill' : 'bold'} />
              </button>
              <ColorDots isCollapsible value={color} onChange={(colorHex) => onEdit(project, { colorHex })} />
              <StatusSelect status={project.status} onChange={(status) => onStatus(project, status)} isCompact />
              <select
                value={project.parentId ?? ''}
                onChange={(event) => onMove(project, event.target.value || null)}
                title="Move under another project"
                aria-label="Parent project"
                className="h-7 max-w-[9rem] truncate rounded-tab bg-transparent px-1 text-fg-faint transition-colors duration-panel ease-panel hover:bg-border-subtle hover:text-fg-prominent"
              >
                <option value="">Top level</option>
                {/* Not under itself or its own subprojects: that would make a loop. */}
                {flattenTree(projects).filter(({ project: other }) => !ids.has(other.id)).map(({ project: other, depth }) => (
                  <option key={other.id} value={other.id}>{'\u00a0\u00a0'.repeat(depth)}{other.name}</option>
                ))}
              </select>
              <button type="button" onClick={() => onDelete(project)} className="flex h-7 items-center rounded-tab px-2 text-fg-faint transition-colors duration-panel ease-panel hover:bg-border-subtle hover:text-accent-link-broken">Delete</button>
            </div>
          </div>
          <div className="text-fg-faint" style={{ fontSize: 'var(--font-size-sm)', lineHeight: 1.35 }}>
            <p>{startedLine}</p>
            <p>{activityLine}</p>
          </div>
        </div>
        <textarea
          ref={descRef}
          value={descDraft}
          onChange={(event) => setDescDraft(event.target.value)}
          onBlur={() => descDraft !== project.description && onEdit(project, { description: descDraft })}
          placeholder="What is this project about?"
          rows={1}
          className="w-full resize-none overflow-hidden bg-transparent p-0 text-fg-muted outline-none placeholder:text-fg-faint"
        />
        <ProjectAnalytics projectIds={ids} color={color} nodes={nodes} />
      </motion.div>

      <motion.div {...rise(1)}>
      <Panel title="Subprojects" count={children.length} actions={<button type="button" onClick={() => setIsAddingChild(true)} className={GHOST_BUTTON}>+ Subproject</button>}>
        <AnimatePresence initial={false}>
        {isAddingChild && (
          <motion.div key="new-subproject" {...COLLAPSE}>
          <input
            autoFocus
            value={childDraft}
            onChange={(event) => setChildDraft(event.target.value)}
            onBlur={createChild}
            onKeyDown={(event) => { if (event.key === 'Enter') createChild(); if (event.key === 'Escape') { setChildDraft(''); setIsAddingChild(false); } }}
            placeholder="Subproject name, then Enter"
            aria-label="Subproject name"
            className={FIELD_CLASS}
          />
          </motion.div>
        )}
        </AnimatePresence>
        {children.length === 0 && !isAddingChild && <p className="px-1 text-fg-faint">No subprojects yet.</p>}
        <AnimatePresence initial={false}>
          {children.map((child) => (
            <motion.div key={child.id} {...LIST_ITEM}>
              <ProjectRow
                project={child}
                projects={projects}
                nodes={nodes}
                onOpen={() => onOpen(child.id)}
                onEdit={(patch) => onEdit(child, patch)}
                onStatus={(status) => onStatus(child, status)}
                onPin={() => onPin(child, !child.isPinned)}
                onDelete={() => onDelete(child)}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </Panel>
      </motion.div>
    </div>
  );
}
