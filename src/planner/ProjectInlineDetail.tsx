import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { PlannerNode, Project } from '../db/queries/planner/types';
import { tally } from './arcDerived';
import { todayKey } from './nodeDerived';
import { usePlannerStore } from './plannerStore';
import { FLOW_WEEKS, weeklyFlow } from './projectFlow';
import { Sparkline } from './Sparkline';

const META_STYLE = { fontSize: 'var(--font-size-xs)' };
const TREND_HEIGHT_PX = 20;

interface ProjectInlineDetailProps {
  project: Project;
  /** The project and everything under it: the finished count and trend cover them all. */
  ids: ReadonlySet<string>;
  nodes: readonly PlannerNode[];
  color: string;
  onAddChild: () => void;
}

/** What an opened project shows under its row: description, its own open tasks, and one quiet line of activity. */
export function ProjectInlineDetail({ project, ids, nodes, color, onAddChild }: ProjectInlineDetailProps) {
  const { addNode, editProject, setCompleted } = usePlannerStore(
    useShallow(({ addNode, editProject, setCompleted }) => ({ addNode, editProject, setCompleted })),
  );
  const [description, setDescription] = useState(project.description);
  const [taskDraft, setTaskDraft] = useState('');
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setDescription(project.description), [project.description]);

  // Grow the description to its text, so there is no empty row under a short one.
  useEffect(() => {
    const field = descriptionRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [description]);

  const openTasks = nodes.filter((node) => node.projectId === project.id && !node.isRoutine && !node.isCompleted);
  const doneCount = tally(nodes, (node) => node.projectId !== null && ids.has(node.projectId)).done;
  const donePerWeek = weeklyFlow(nodes, ids, todayKey()).map((week) => week.done);

  function addTask() {
    const title = taskDraft.trim();
    if (!title) return;
    setTaskDraft('');
    void addNode({ title, projectId: project.id });
  }

  return (
    <div className="flex flex-col gap-1 pb-3 pr-3 pt-1.5">
      <textarea
        ref={descriptionRef}
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        onBlur={() => { if (description !== project.description) void editProject(project.id, { description }); }}
        placeholder="What is this project about?"
        aria-label="Description"
        rows={1}
        className="w-full resize-none overflow-hidden bg-transparent p-0 text-fg-muted outline-none placeholder:text-fg-faint"
      />
      {openTasks.map((task) => (
        <div key={task.id} className="flex min-h-[1.75rem] items-center gap-2.5">
          <button
            type="button"
            aria-label={`Mark done: ${task.title}`}
            onClick={() => void setCompleted(task.id, true)}
            className="h-4 w-4 shrink-0 rounded-full border-2 transition-colors duration-panel ease-panel hover:bg-border-strong"
            style={{ borderColor: color }}
          />
          <span className="min-w-0 flex-1 truncate text-fg-prominent">{task.title}</span>
        </div>
      ))}
      <input
        value={taskDraft}
        onChange={(event) => setTaskDraft(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) addTask(); }}
        placeholder="+ Add a task, then Enter"
        aria-label={`Add a task to ${project.name}`}
        className="min-h-[1.75rem] w-full bg-transparent p-0 text-fg-prominent outline-none placeholder:text-fg-faint"
      />
      <div className="flex items-center gap-3 pt-1 text-fg-faint" style={META_STYLE}>
        <button type="button" onClick={onAddChild} className="text-fg-muted transition-colors duration-panel ease-panel hover:text-fg-prominent">+ Subproject</button>
        <span className="ml-auto tabular-nums">{doneCount} done</span>
        <div className="w-32"><Sparkline series={[{ values: donePerWeek, color }]} height={TREND_HEIGHT_PX} label={`Tasks finished per week, last ${FLOW_WEEKS} weeks`} /></div>
      </div>
    </div>
  );
}
