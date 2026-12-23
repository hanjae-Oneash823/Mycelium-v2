import { themedInk } from '../design/themedInk';
import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CaretRight, PushPin } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import type { EntityStatus, PlannerNode, Project } from '../db/queries/planner/types';
import type { ProjectPatch } from '../db/queries/planner/structure';
import { fractionDone, tally } from './arcDerived';
import { COLLAPSE } from './plannerMotion';
import { IconPicker } from './IconPicker';
import { ProjectIcon, defaultProjectIcon } from './plannerIcons';
import { childrenOf, projectColor, subtreeIds } from './projectTree';
import { ProgressRing } from './ProgressRing';
import { StatusSelect } from './StatusSelect';
import { CARD_FILL_CLASS, CARD_HOVER_FILL_CLASS, FIELD_CLASS } from './plannerStyles';

interface ProjectRowProps {
  project: Project;
  projects: readonly Project[];
  nodes: readonly PlannerNode[];
  /** Opens this project in the detail pane, to see its own subprojects. */
  onOpen: () => void;
  onEdit: (patch: ProjectPatch) => void;
  onStatus: (status: EntityStatus) => void;
  onPin: () => void;
  onDelete: () => void;
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex min-w-0 flex-1 flex-col gap-1 text-fg-muted" style={{ fontSize: 'var(--font-size-sm)' }}>{label}{children}</label>;
}

/** One subproject: a summary line (its counts include its own subprojects) that expands in place into its edit form, so no modal is needed. */
export function ProjectRow({ project, projects, nodes, onOpen, onEdit, onStatus, onPin, onDelete }: ProjectRowProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const ids = subtreeIds(projects, project.id);
  const counts = tally(nodes, (node) => node.projectId !== null && ids.has(node.projectId));
  const color = projectColor(projects, project.id);
  const childCount = childrenOf(projects, project.id).length;
  const isDimmed = project.status !== 'active';

  const commitName = () => {
    const trimmed = name.trim();
    if (!trimmed) setName(project.name);
    else if (trimmed !== project.name) onEdit({ name: trimmed });
  };

  return (
    <div className={`flex flex-col rounded-tab border transition-colors duration-panel ease-panel ${isOpen ? `border-border-strong ${CARD_FILL_CLASS}` : `border-border-subtle bg-bg ${CARD_HOVER_FILL_CLASS}`} ${isDimmed ? 'opacity-60' : ''}`}>
      <button type="button" onClick={() => setIsOpen((open) => !open)} aria-expanded={isOpen} className="flex items-center gap-3 px-3 py-2 text-left">
        <CaretRight size={ICON_SIZE.xs} className={`shrink-0 text-fg-faint transition-transform duration-panel ease-panel ${isOpen ? 'rotate-90' : ''}`} />
        <ProjectIcon project={project} projects={projects} size={ICON_SIZE.lg} className="shrink-0" />
        <span className={`min-w-0 flex-1 truncate text-fg-prominent ${project.status === 'done' ? 'line-through' : ''}`}>{project.name}</span>
        {childCount > 0 && <span className="shrink-0 text-fg-faint" style={{ fontSize: 'var(--font-size-xs)' }}>{childCount} inside</span>}
        {project.isPinned && <PushPin size={ICON_SIZE.sm} weight="fill" className="shrink-0" style={{ color: themedInk(color) }} aria-label="pinned" />}
        <span className="w-12 shrink-0 text-right text-fg-faint tabular-nums" style={{ fontSize: 'var(--font-size-sm)' }}>{counts.done}/{counts.total}</span>
        <ProgressRing fraction={fractionDone(counts)} color={color} label={`${project.name} progress`} value={counts.done} max={counts.total} size={22} stroke={2.5} />
      </button>

      <AnimatePresence initial={false}>
      {isOpen && (
        <motion.div key="form" {...COLLAPSE}>
        <div className="flex flex-col gap-3 border-t border-border-subtle p-3">
          <div className="flex items-center gap-2">
            <IconPicker value={project.icon} color={color} fallback={defaultProjectIcon(project)} onChange={(icon) => onEdit({ icon })} />
            <input value={name} onChange={(event) => setName(event.target.value)} onBlur={commitName} onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} aria-label="Project name" className={FIELD_CLASS} />
          </div>
          <textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            onBlur={() => description !== project.description && onEdit({ description })}
            placeholder="Description…"
            rows={2}
            className={`${FIELD_CLASS} resize-none`}
          />
          <div className="flex items-end gap-2">
            <Labeled label="Status"><StatusSelect status={project.status} onChange={onStatus} className="w-full" /></Labeled>
            <button type="button" onClick={onOpen} className="shrink-0 px-2 py-1.5 text-fg-muted transition-colors duration-panel ease-panel hover:text-fg-prominent">Open</button>
            <button type="button" onClick={onPin} className="shrink-0 px-2 py-1.5 text-fg-muted transition-colors duration-panel ease-panel hover:text-fg-prominent">{project.isPinned ? 'Unpin' : 'Pin'}</button>
            <button type="button" onClick={onDelete} className="shrink-0 px-2 py-1.5 text-fg-faint transition-colors duration-panel ease-panel hover:text-accent-link-broken">Delete</button>
          </div>
        </div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
