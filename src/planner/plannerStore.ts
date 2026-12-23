import { create } from 'zustand';
import type Database from '@tauri-apps/plugin-sql';
import { ulid } from 'ulid';
import { getPlannerDb } from '../db/plannerClient';
import { listGroups, setNodeGroups } from '../db/queries/planner/groups';
import {
  addSubTask, deleteNode, insertNode, listEdges, listNodes, listSubTasks, setNodeCompleted, setNodeOrder, setSubTaskCompleted, updateNode,
  type NewNodeInput, type NodePatch,
} from '../db/queries/planner/nodes';
import {
  createRoutine, deleteRoutine, fillMissingRoutineNodes, listRoutines, moveRoutineOccurrence, routineCompletedCounts,
  setRoutineArchived, skipRoutineRange, updateRoutine, type RoutineFields,
} from '../db/queries/planner/routines';
import {
  cascadeProjectStatus, createProject, deleteProject, listProjects, moveProject, setPinOrder, setProjectOrder, setProjectPinned, updateProject,
  type NewProjectInput, type ProjectPatch,
} from '../db/queries/planner/structure';
import type { EntityStatus, Project, SubTask } from '../db/queries/planner/types';
import { nowIso } from '../db/queries/planner/util';
import { withNodeAdded, withNodeCompleted, withNodeEdited, withNodeOrder, withNodeRemoved, type PlannerData } from './optimisticPatches';
import { createOptimisticQueue } from './optimisticQueue';

interface PlannerState extends PlannerData {
  vaultRoot: string | null;
  isLoaded: boolean;
  /** Message from the last failed database call; the planner view shows it until dismissed. */
  error: string | null;
  /** Subtasks by node id, filled on demand when a node is opened. */
  subTasks: Record<string, SubTask[]>;

  load: (vaultRoot: string) => Promise<void>;
  refresh: () => Promise<void>;
  /** Resolves when every change made so far has been written. */
  settled: () => Promise<void>;
  dismissError: () => void;

  // These five show at once and are taken back if the write fails; every other change shows after its write and reload.
  addNode: (input: NewNodeInput) => Promise<void>;
  editNode: (id: string, patch: NodePatch) => Promise<void>;
  setCompleted: (id: string, isCompleted: boolean) => Promise<void>;
  /** Saves a manual order: `orderedIds` first to last. */
  reorderNodes: (orderedIds: readonly string[]) => Promise<void>;
  removeNode: (id: string) => Promise<void>;
  setGroups: (nodeId: string, groupIds: readonly string[]) => Promise<void>;

  /** Resolves to the new project, or null when the write failed. */
  addProject: (input: NewProjectInput) => Promise<Project | null>;
  editProject: (id: string, patch: ProjectPatch) => Promise<void>;
  /** Moves a project under another (null = top level); moving it inside itself is refused with an error. */
  moveProject: (id: string, parentId: string | null) => Promise<void>;
  /** Sets the status of the project and everything under it. */
  setProjectStatus: (id: string, status: EntityStatus) => Promise<void>;
  /** Saves a sibling ranking: `orderedIds` first to last. */
  reorderProjects: (orderedIds: readonly string[]) => Promise<void>;
  /** Deletes the project; its subprojects, tasks and routines move up to its parent. */
  removeProject: (id: string) => Promise<void>;
  /** Pins (to the end of the pinned list) or unpins a project. */
  pinProject: (id: string, isPinned: boolean) => Promise<void>;
  /** Saves the pinned ranking: `orderedIds` first to last. */
  reorderPinned: (orderedIds: readonly string[]) => Promise<void>;

  loadSubTasks: (nodeId: string) => Promise<void>;
  addSubTask: (nodeId: string, title: string) => Promise<void>;
  toggleSubTask: (nodeId: string, subTaskId: string, isCompleted: boolean) => Promise<void>;

  /** Creates the routine when `id` is null, otherwise saves edits; either way its nodes are (re)generated. */
  saveRoutine: (id: string | null, fields: RoutineFields) => Promise<void>;
  removeRoutine: (id: string) => Promise<void>;
  /** Archives a routine (or brings it back): no upcoming occurrences while archived, history kept. */
  archiveRoutine: (id: string, isArchived: boolean) => Promise<void>;
  /** Skips a routine's occurrences from `from` to `to` (inclusive); one day is a plain skip, more is a pause. */
  skipRoutine: (id: string, from: string, to: string) => Promise<void>;
  /** Moves one occurrence to another day/time (null time = all day) without touching the rule. */
  moveOccurrence: (id: string, fromDate: string, toDate: string, toTime: string | null) => Promise<void>;
}

const EMPTY_DATA: PlannerData = { projects: [], groups: [], nodes: [], edges: [], routines: [], routineDoneCounts: {} };

/** Reads everything. */
async function fetchAll(db: Database): Promise<PlannerData> {
  const [projects, groups, nodes, edges, routines, routineDoneCounts] = await Promise.all([
    listProjects(db), listGroups(db), listNodes(db), listEdges(db), listRoutines(db), routineCompletedCounts(db),
  ]);
  return { projects, groups, nodes, edges, routines, routineDoneCounts };
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const usePlannerStore = create<PlannerState>((set, get) => {
  const queue = createOptimisticQueue<PlannerData>(EMPTY_DATA, (data) => set(data));

  /** Queues a database change followed by a reload; `apply` shows it right away (see optimisticQueue.ts). A failure is stored in `error` for the UI instead of being dropped. */
  async function mutate(work: (db: Database) => Promise<unknown>, apply?: (data: PlannerData) => PlannerData): Promise<void> {
    const { vaultRoot } = get();
    if (!vaultRoot) {
      set({ error: 'The planner is not loaded yet.' });
      return;
    }
    try {
      await queue.run({
        write: async () => work(await getPlannerDb(vaultRoot)),
        read: async () => fetchAll(await getPlannerDb(vaultRoot)),
        apply,
      });
    } catch (error) {
      set({ error: messageOf(error) });
    }
  }

  return {
    ...EMPTY_DATA,
    vaultRoot: null,
    isLoaded: false,
    error: null,
    subTasks: {},

    load: async (vaultRoot) => {
      set({ vaultRoot, isLoaded: false, error: null });
      await mutate(fillMissingRoutineNodes);
      set({ isLoaded: true });
    },

    refresh: () => mutate(async () => {}),
    settled: queue.settled,
    dismissError: () => set({ error: null }),

    // Ids and times are fixed here, not inside `apply`, which may be replayed.
    addNode: (input) => {
      const node = { ...input, id: input.id ?? ulid() };
      const now = nowIso();
      return mutate((db) => insertNode(db, node), (data) => withNodeAdded(data, node, now));
    },
    editNode: (id, patch) => {
      const now = nowIso();
      return mutate((db) => updateNode(db, id, patch), (data) => withNodeEdited(data, id, patch, now));
    },
    setCompleted: (id, isCompleted) => {
      const now = nowIso();
      return mutate((db) => setNodeCompleted(db, id, isCompleted), (data) => withNodeCompleted(data, id, isCompleted, now));
    },
    reorderNodes: (orderedIds) => {
      const now = nowIso();
      return mutate((db) => setNodeOrder(db, orderedIds), (data) => withNodeOrder(data, orderedIds, now));
    },
    removeNode: (id) => mutate((db) => deleteNode(db, id), (data) => withNodeRemoved(data, id)),
    setGroups: (nodeId, groupIds) => mutate((db) => setNodeGroups(db, nodeId, groupIds)),

    addProject: async (input) => {
      let created: Project | null = null;
      await mutate(async (db) => { created = await createProject(db, input); });
      return created;
    },
    editProject: (id, patch) => mutate((db) => updateProject(db, id, patch)),
    moveProject: (id, parentId) => mutate((db) => moveProject(db, id, parentId)),
    setProjectStatus: (id, status) => mutate((db) => cascadeProjectStatus(db, id, status)),
    reorderProjects: (orderedIds) => mutate((db) => setProjectOrder(db, orderedIds)),
    removeProject: (id) => mutate((db) => deleteProject(db, id)),
    pinProject: (id, isPinned) => mutate((db) => setProjectPinned(db, id, isPinned)),
    reorderPinned: (orderedIds) => mutate((db) => setPinOrder(db, orderedIds)),

    loadSubTasks: async (nodeId) => {
      const { vaultRoot } = get();
      if (!vaultRoot) return;
      try {
        await queue.settled(); // a task shown a moment ago may not have its subtasks written yet
        const subTasks = await listSubTasks(await getPlannerDb(vaultRoot), nodeId);
        set((state) => ({ subTasks: { ...state.subTasks, [nodeId]: subTasks } }));
      } catch (error) {
        set({ error: messageOf(error) });
      }
    },
    addSubTask: async (nodeId, title) => {
      const count = get().subTasks[nodeId]?.length ?? 0;
      await mutate(async (db) => { await addSubTask(db, nodeId, title, count); });
      await get().loadSubTasks(nodeId);
    },
    toggleSubTask: async (nodeId, subTaskId, isCompleted) => {
      await mutate((db) => setSubTaskCompleted(db, subTaskId, isCompleted));
      await get().loadSubTasks(nodeId);
    },

    saveRoutine: (id, fields) => mutate(async (db) => {
      if (id) await updateRoutine(db, id, fields);
      else await createRoutine(db, fields);
    }),
    removeRoutine: (id) => mutate((db) => deleteRoutine(db, id)),
    archiveRoutine: (id, isArchived) => mutate((db) => setRoutineArchived(db, id, isArchived)),
    skipRoutine: (id, from, to) => mutate((db) => skipRoutineRange(db, id, from, to)),
    moveOccurrence: (id, fromDate, toDate, toTime) => mutate((db) => moveRoutineOccurrence(db, id, fromDate, toDate, toTime)),
  };
});
