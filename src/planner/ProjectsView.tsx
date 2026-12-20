import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { EntityStatus, Project } from '../db/queries/planner/types';
import { ConfirmModal } from './ConfirmModal';
import { ProjectDetail } from './ProjectDetail';
import { ProjectList } from './ProjectList';
import { usePlannerStore } from './plannerStore';
import { PANEL_EASE } from './plannerMotion';
import { childrenOf, projectPath, rootOf, subtreeIds } from './projectTree';

type Confirm =
  | { kind: 'delete'; project: Project }
  | { kind: 'status'; project: Project; status: EntityStatus };

const activeFirst = (projects: readonly Project[]): Project[] => [...projects].sort((a, b) => Number(a.status !== 'active') - Number(b.status !== 'active'));

/** Planner tab for managing projects: the top-level ones in a list on the left, the open one (at any depth) on the right. */
export function ProjectsView() {
  const { projects, nodes, addProject, editProject, reorderProjects, setProjectStatus, removeProject, pinProject, moveProject } = usePlannerStore();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const roots = activeFirst(childrenOf(projects, null));
  // The open project falls back to the first top-level one when none is picked or it was deleted.
  const project = projects.find((candidate) => candidate.id === selectedId) ?? roots[0] ?? null;
  const subprojectCount = (target: Project) => subtreeIds(projects, target.id).size - 1;

  /** Reactivating touches only this project (its finished subprojects stay finished); done or archived carries down, asking first when there is anything below. */
  function changeStatus(target: Project, status: EntityStatus) {
    if (status === 'active') void editProject(target.id, { status });
    else if (subprojectCount(target) === 0) void setProjectStatus(target.id, status);
    else setConfirm({ kind: 'status', project: target, status });
  }

  function runConfirm() {
    if (!confirm) return;
    if (confirm.kind === 'delete') {
      void removeProject(confirm.project.id);
      if (confirm.project.id === project?.id) setSelectedId(confirm.project.parentId);
    } else {
      void setProjectStatus(confirm.project.id, confirm.status);
    }
    setConfirm(null);
  }

  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="w-[300px] shrink-0">
        <ProjectList
          roots={roots}
          projects={projects}
          nodes={nodes}
          selectedId={rootOf(projects, project?.id ?? null)?.id ?? null}
          onSelect={setSelectedId}
          onCreate={(name, colorHex) => void addProject({ name, colorHex })}
          onReorder={(ids) => void reorderProjects(ids)}
        />
      </div>

      <div className="min-w-[360px] flex-1">
        <AnimatePresence mode="wait" initial={false}>
        {project ? (
          <motion.div key={project.id} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.12, ease: PANEL_EASE }}>
          <ProjectDetail
            project={project}
            projects={projects}
            nodes={nodes}
            onOpen={setSelectedId}
            onEdit={(target, patch) => void editProject(target.id, patch)}
            onStatus={changeStatus}
            onPin={(target, isPinned) => void pinProject(target.id, isPinned)}
            onDelete={(target) => setConfirm({ kind: 'delete', project: target })}
            onAddChild={(name) => void addProject({ name, parentId: project.id })}
            onMove={(target, parentId) => void moveProject(target.id, parentId)}
          />
          </motion.div>
        ) : (
          <motion.p key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="pt-10 text-center text-fg-faint">Create a project to start organizing.</motion.p>
        )}
        </AnimatePresence>
      </div>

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
    </div>
  );
}
