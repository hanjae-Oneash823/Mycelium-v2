// Domain types for planner.sqlite (see migrations/planner/0001_init.sql).
// Field names mirror the columns in camelCase. The src/planner/* mocks define
// their own simplified UI-only shapes; those get replaced by these when wired.

export type NodeType = 'task' | 'event';
/** Where a task lives: now (hand-ranked, where new tasks land), later, or someday. Events and routine occurrences ignore it. */
export type Pool = 'now' | 'later' | 'someday';
export type EntityStatus = 'active' | 'done' | 'archived';
/** Mycelium only ever stores 0 (normal) or 1 (important). */
export type Importance = 0 | 1;

/** The one container: projects nest under `parentId` as deep as needed (a null parent is top level). */
export interface Project {
  id: string;
  parentId: string | null;
  name: string;
  /** A Phosphor icon name (see planner/plannerIcons.tsx); '' means the default. */
  icon: string;
  /** Null inherits the nearest ancestor's color (see planner/projectTree.ts). */
  colorHex: string | null;
  description: string;
  status: EntityStatus;
  startDate: string | null;
  endDate: string | null;
  /** Position among its siblings; lower first, null after the ranked ones. */
  sortOrder: number | null;
  /** Kept in front: a workspace in the sidebar and a card in the dashboard's sprint box. */
  isPinned: boolean;
  /** Position among pinned projects; lower first, null after the ranked ones. */
  pinOrder: number | null;
  createdAt: string;
}

export interface PlannerGroup {
  id: string;
  name: string;
  colorHex: string;
  sortOrder: number;
  isUngrouped: boolean;
  createdAt: string;
}

export interface PlannerNode {
  id: string;
  projectId: string | null;
  title: string;
  nodeType: NodeType;
  pool: Pool;
  /** Manual position within its pool (Now is a ranking); null until the task has been reordered. Lower comes first. */
  sortOrder: number | null;
  /** Local wall-clock: YYYY-MM-DD (date only) or YYYY-MM-DDTHH:MM:SS. */
  plannedStartAt: string | null;
  /** YYYY-MM-DD */
  dueAt: string | null;
  actualCompletedAt: string | null;
  estimatedDurationMinutes: number | null;
  importanceLevel: Importance;
  isCompleted: boolean;
  isLocked: boolean;
  isPinned: boolean;
  isFrogPinned: boolean;
  isRoutine: boolean;
  routineId: string | null;
  createdAt: string;
  updatedAt: string;
  groupIds: string[];
  subTotal: number;
  subDone: number;
}

export interface SubTask {
  id: string;
  nodeId: string;
  title: string;
  isCompleted: boolean;
  sortOrder: number;
  createdAt: string;
}

/** Dependency: `sourceId` blocks `targetId`. */
export interface NodeEdge {
  id: string;
  projectId: string;
  sourceId: string;
  targetId: string;
  createdAt: string;
}

export type RuleFreq = 'daily' | 'weekly' | 'monthly' | 'manual';

export interface RoutineRule {
  id: string;
  routineId: string;
  sortOrder: number;
  freq: RuleFreq;
  repeatInterval: number;
  /** Weekly only, 0 = Sun … 6 = Sat. Empty means "every N weeks from the start date". */
  days: number[];
  startDate: string;
  endMode: 'count' | 'date';
  endCount: number | null;
  endDate: string | null;
  /** HH:MM */
  startTime: string | null;
  durationMinutes: number | null;
  exceptions: string[];
}

export type RoutineRuleInput = Omit<RoutineRule, 'id' | 'routineId' | 'sortOrder'>;

export interface Routine {
  id: string;
  title: string;
  nodeType: NodeType;
  projectId: string | null;
  importanceLevel: Importance;
  /** Archived routines keep their history but generate nothing new. */
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
  rules: RoutineRule[];
  groupIds: string[];
}

export interface WorkLocation {
  id: string;
  name: string;
  createdAt: string;
}

export type SessionStatus = 'planned' | 'active' | 'paused' | 'completed' | 'interrupted';
export type SessionNodeStatus = 'queued' | 'in_progress' | 'done' | 'incomplete';

export interface WorkSession {
  id: string;
  title: string;
  locationId: string | null;
  locationName: string | null;
  plannedDate: string;
  /** ISO UTC instants. */
  actualStart: string | null;
  actualEnd: string | null;
  status: SessionStatus;
  createdAt: string;
}

export interface SessionNode {
  sessionId: string;
  nodeId: string;
  sortOrder: number;
  status: SessionNodeStatus;
  timeStarted: string | null;
  timeFinished: string | null;
  totalMinutes: number | null;
  title: string;
  nodeType: NodeType;
  projectId: string | null;
  /** The task's top-level project (what used to be its arc), for grouping time by area. */
  rootId: string | null;
  rootName: string | null;
  rootColor: string | null;
}

export interface UserCapacity {
  id: string;
  dailyMinutes: number;
  peakStart: string;
  peakEnd: string;
  updatedAt: string;
}
