import type { NewNodeInput, NodePatch } from '../db/queries/planner/nodes.ts';
import type { NodeEdge, PlannerGroup, PlannerNode, Project, Routine } from '../db/queries/planner/types.ts';

// What each write in db/queries/planner/nodes.ts does, made in memory. planner.check.ts compares the two.

export interface PlannerData {
  /** Every project at every depth; see projectTree.ts for walking it. */
  projects: Project[];
  groups: PlannerGroup[];
  nodes: PlannerNode[];
  edges: NodeEdge[];
  routines: Routine[];
  /** routine id → completed generated nodes. */
  routineDoneCounts: Record<string, number>;
}

function countRoutineDone(nodes: readonly PlannerNode[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const { isRoutine, isCompleted, routineId } of nodes) {
    if (isRoutine && isCompleted && routineId) counts.set(routineId, (counts.get(routineId) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}

const patchNode = (data: PlannerData, id: string, patch: (node: PlannerNode) => PlannerNode): PlannerData => ({
  ...data, nodes: data.nodes.map((node) => (node.id === id ? patch(node) : node)),
});

export function withNodeAdded(data: PlannerData, input: NewNodeInput & { id: string }, now: string): PlannerData {
  const ungroupedId = data.groups.find((group) => group.isUngrouped)?.id;
  const realGroups = [...new Set((input.groupIds ?? []).filter((id) => id !== ungroupedId))];
  const node: PlannerNode = {
    id: input.id, projectId: input.projectId ?? null, title: input.title, nodeType: input.nodeType ?? 'task', pool: input.pool ?? 'now',
    sortOrder: input.sortOrder ?? null, plannedStartAt: input.plannedStartAt ?? null, dueAt: input.dueAt ?? null, actualCompletedAt: null,
    estimatedDurationMinutes: input.estimatedDurationMinutes ?? null, importanceLevel: input.importanceLevel ?? 0,
    isCompleted: false, isLocked: false, isPinned: false, isFrogPinned: false, isRoutine: input.isRoutine ?? false, routineId: input.routineId ?? null,
    createdAt: now, updatedAt: now, groupIds: realGroups.length > 0 || !ungroupedId ? realGroups : [ungroupedId],
    subTotal: input.subTaskTitles?.length ?? 0, subDone: 0,
  };
  return { ...data, nodes: [...data.nodes, node] };
}

/** Like the SQL, an undefined field means "leave it alone". */
export function withNodeEdited(data: PlannerData, id: string, patch: NodePatch, now: string): PlannerData {
  const defined = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as NodePatch;
  return patchNode(data, id, (node) => ({ ...node, ...defined, updatedAt: now }));
}

export function withNodeCompleted(data: PlannerData, id: string, isCompleted: boolean, now: string): PlannerData {
  const next = patchNode(data, id, (node) =>
    isCompleted && node.isCompleted ? node : { ...node, isCompleted, actualCompletedAt: isCompleted ? now : null, updatedAt: now });
  return { ...next, routineDoneCounts: countRoutineDone(next.nodes) };
}

export function withNodeOrder(data: PlannerData, orderedIds: readonly string[], now: string): PlannerData {
  const ranks = new Map(orderedIds.map((id, index) => [id, index + 1]));
  return {
    ...data,
    nodes: data.nodes.map((node) => {
      const sortOrder = ranks.get(node.id);
      return sortOrder === undefined ? node : { ...node, sortOrder, updatedAt: now };
    }),
  };
}

export function withNodeRemoved(data: PlannerData, id: string): PlannerData {
  const nodes = data.nodes.filter((node) => node.id !== id);
  return {
    ...data, nodes, edges: data.edges.filter((edge) => edge.sourceId !== id && edge.targetId !== id), routineDoneCounts: countRoutineDone(nodes),
  };
}
