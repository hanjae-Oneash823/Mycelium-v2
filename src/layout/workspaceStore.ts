import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { Project } from '../db/queries/planner/types';
import { usePlannerStore } from '../planner/plannerStore';
import { pinnedProjects } from '../planner/sprintDerived';
import { projectColor } from '../planner/projectTree';
import { toRelativePath } from '../vault/syncEngine';
import { reorderIds } from './tabOrder';
import {
  AGENT_TAB_ID,
  DEFAULT_WORKSPACE,
  emptyWorkspace,
  addTabCopy,
  exitSplit,
  joinSplit,
  leaveSplit,
  neighborWorkspaceName,
  remapWorkspace,
  removeFromWorkspace,
  reorderPane,
  workspaceNameError,
  type Workspace,
} from './workspaces';

interface WorkspaceState {
  workspaces: Workspace[];
  /** The chosen workspace's key; read it through `currentWorkspaceKey`, which handles one that was unpinned. */
  currentName: string;
  /** The saved focus, held back here rather than applied with the restored
   *  tabs: mounting a note's editor at startup, before the note index has
   *  loaded, crashed the web process. AppEffects applies it once notes exist. */
  pendingActiveId: string | null;
}

/** A workspace is the default one or a pinned project: each keeps its tabs under its key
 *  (`Workspace.name` holds 'default' or the project's id). An unpinned project's tabs stay
 *  saved, hidden, and come back if it is pinned again.
 *
 *  Holds every workspace's tabs plus which one is current. The tab commands
 *  (open/close/reorder) act on the current workspace; rename, move and
 *  delete act on all of them, so a note's tab follows it (or disappears with
 *  it) no matter which workspace it lives in. */
export const useWorkspaceStore = create<WorkspaceState>(() => ({
  workspaces: [emptyWorkspace(DEFAULT_WORKSPACE)],
  currentName: DEFAULT_WORKSPACE,
  pendingActiveId: null,
}));

const projects = (): Project[] => usePlannerStore.getState().projects;

const workspaceNamesOf = (all: readonly Project[]): string[] => [DEFAULT_WORKSPACE, ...pinnedProjects(all).map((project) => project.id)];

const workspaceLabelsOf = (all: readonly Project[]): Record<string, string> =>
  Object.fromEntries([[DEFAULT_WORKSPACE, DEFAULT_WORKSPACE], ...pinnedProjects(all).map((project) => [project.id, project.name])]);

const colorOf = (all: readonly Project[], key: string): string | null => (key === DEFAULT_WORKSPACE ? null : projectColor(all, key, '') || null);

/** Until the planner has loaded nothing is pinned yet, so keep the saved choice rather than fall back. */
const resolveKey = (all: readonly Project[], currentName: string): string =>
  all.length === 0 || workspaceNamesOf(all).includes(currentName) ? currentName : DEFAULT_WORKSPACE;

export const currentWorkspaceKey = (): string => resolveKey(projects(), useWorkspaceStore.getState().currentName);

export const hasOtherWorkspaces = (): boolean => workspaceNamesOf(projects()).length > 1;

/** Stands in for a workspace with no tab state yet; one object, so selectors into it stay stable. */
const EMPTY_WORKSPACE = emptyWorkspace('');

const workspaceAt = (workspaces: readonly Workspace[], key: string): Workspace => workspaces.find((workspace) => workspace.name === key) ?? EMPTY_WORKSPACE;

/** The current workspace's tabs, focus, flags and splits right now. Its `name` may be blank; use `currentWorkspaceKey`. */
export const currentWorkspace = (): Workspace => workspaceAt(useWorkspaceStore.getState().workspaces, currentWorkspaceKey());

export function useWorkspaceKey(): string {
  const currentName = useWorkspaceStore((state) => state.currentName);
  return usePlannerStore((state) => resolveKey(state.projects, currentName));
}

/** One piece of the current workspace; `select` must return a primitive or something already held in the store. */
export function useCurrentWorkspace<T>(select: (workspace: Workspace) => T): T {
  const key = useWorkspaceKey();
  return useWorkspaceStore((state) => select(workspaceAt(state.workspaces, key)));
}

/** The focused tab's vault-relative path; null on the Agent tab. */
export const useActiveRelativePath = (vaultRoot: string): string | null =>
  useCurrentWorkspace((workspace) => (workspace.active === AGENT_TAB_ID ? null : toRelativePath(vaultRoot, workspace.active)));

export const useWorkspaceNames = (): string[] => usePlannerStore(useShallow((state) => workspaceNamesOf(state.projects)));

export const useWorkspaceLabels = (): Record<string, string> => usePlannerStore(useShallow((state) => workspaceLabelsOf(state.projects)));

export const useWorkspaceColors = (): Record<string, string | null> =>
  usePlannerStore(useShallow((state) => Object.fromEntries(workspaceNamesOf(state.projects).map((key) => [key, colorOf(state.projects, key)]))));

/** The current workspace's color (null = none). */
export function useWorkspaceColor(): string | null {
  const key = useWorkspaceKey();
  return usePlannerStore((state) => (workspaceNamesOf(state.projects).includes(key) ? colorOf(state.projects, key) : null));
}

function setWorkspaces(update: (previous: Workspace[]) => Workspace[]): void {
  useWorkspaceStore.setState((state) => ({ workspaces: update(state.workspaces) }));
}

function setCurrentName(currentName: string): void {
  useWorkspaceStore.setState({ currentName });
}

/** Puts back a saved session, holding its focus in `pendingActiveId`. */
export function restoreWorkspaces(restored: Workspace[], restoredName: string): void {
  const saved = restored.find((workspace) => workspace.name === restoredName);
  useWorkspaceStore.setState({
    workspaces: restored.map((w) => (w === saved ? { ...w, active: AGENT_TAB_ID } : w)),
    currentName: restoredName,
    pendingActiveId: saved && saved.active !== AGENT_TAB_ID ? saved.active : null,
  });
}

/** Gives the restored tab its focus back. */
export function applyPendingActive(): void {
  const { pendingActiveId } = useWorkspaceStore.getState();
  if (pendingActiveId === null) return;
  setActiveTabId(pendingActiveId);
  useWorkspaceStore.setState({ pendingActiveId: null });
}

/** Applies to the current workspace, creating its tab state the first time it is used. */
function updateCurrent(update: (workspace: Workspace) => Workspace): void {
  const key = currentWorkspaceKey();
  setWorkspaces((prev) =>
    prev.some((workspace) => workspace.name === key)
      ? prev.map((workspace) => (workspace.name === key ? update(workspace) : workspace))
      : [...prev, update(emptyWorkspace(key))],
  );
}

function updateAll(update: (workspace: Workspace) => Workspace): void {
  setWorkspaces((prev) => prev.map(update));
}

/** Opens a note's tab, focusing it if already open rather than duplicating it. */
export function openAbsolutePath(absolutePath: string): void {
  updateCurrent((w) => ({
    ...w,
    tabs: w.tabs.includes(absolutePath) ? w.tabs : [...w.tabs, absolutePath],
    active: absolutePath,
  }));
}

/** Closes a tab in the current workspace. */
export function closeTab(tabId: string): void {
  updateCurrent((w) => removeFromWorkspace(w, (id) => id === tabId));
}

/** Closes every tab in the current workspace. */
export function closeAllTabs(): void {
  updateCurrent((w) => removeFromWorkspace(w, () => true));
}

/** Removes matching tabs from every workspace — a deleted note or folder. */
export function removeTabsEverywhere(shouldRemove: (tabId: string) => boolean): void {
  updateAll((w) => removeFromWorkspace(w, shouldRemove));
}

export function renameTabId(oldId: string, newId: string): void {
  updateAll((w) => remapWorkspace(w, (id) => (id === oldId ? newId : id)));
}

/** Remaps every tab under `oldAbsolutePrefix` (a moved or renamed folder)
 *  to the equivalent path under `newAbsolutePrefix`. */
export function remapTabsUnderFolder(oldAbsolutePrefix: string, newAbsolutePrefix: string): void {
  const withSlash = `${oldAbsolutePrefix}/`;
  updateAll((w) =>
    remapWorkspace(w, (id) => (id.startsWith(withSlash) ? `${newAbsolutePrefix}/${id.slice(withSlash.length)}` : id)),
  );
}

/** Moves `draggedId` to sit next to `targetId` — after it when `placeAfter`
 *  is true, so dropping past the last tab can still reach the rightmost
 *  position. */
export function reorderTabs(draggedId: string, targetId: string, placeAfter: boolean): void {
  updateCurrent((w) => ({ ...w, tabs: reorderIds(w.tabs, draggedId, targetId, placeAfter) }));
}

/** Drops `draggedId` into `targetId`'s split view (see joinSplit). */
export function joinTabs(draggedId: string, targetId: string): void {
  updateCurrent((w) => joinSplit(w, draggedId, targetId));
}

/** Opens a note (if it isn't already) straight into `paneId`'s split view.
 *  A full split just opens it as a plain tab. */
export function openIntoSplit(absolutePath: string, paneId: string): void {
  updateCurrent((w) => {
    const opened = w.tabs.includes(absolutePath) ? w : { ...w, tabs: [...w.tabs, absolutePath] };
    const joined = joinSplit(opened, absolutePath, paneId);
    return joined === opened ? { ...opened, active: absolutePath } : joined;
  });
}

export function leaveTabSplit(tabId: string): void {
  updateCurrent((w) => leaveSplit(w, tabId));
}

export function exitTabSplit(tabId: string): void {
  updateCurrent((w) => exitSplit(w, tabId));
}

export function reorderSplitPanes(draggedId: string, targetId: string, placeAfter: boolean): void {
  updateCurrent((w) => reorderPane(w, draggedId, targetId, placeAfter));
}

export function setActiveTabId(tabId: string): void {
  updateCurrent((w) => ({ ...w, active: tabId }));
}

/** Steps to the next/previous workspace (wrapping). Returns the new name,
 *  or null when there's nowhere to go. */
export function stepWorkspace(step: 1 | -1): string | null {
  const names = workspaceNamesOf(projects());
  if (names.length < 2) return null;
  const next = neighborWorkspaceName(names, currentWorkspaceKey(), step);
  setCurrentName(next);
  return next;
}

/** Creates a top-level pinned project and switches to it. Returns an error message
 *  when the name is unusable, else null. */
export function createWorkspace(name: string): string | null {
  const error = workspaceNameError(Object.values(workspaceLabelsOf(projects())), name);
  if (error) return error;
  void usePlannerStore.getState().addProject({ name: name.trim(), isPinned: true }).then((project) => {
    if (project) setCurrentName(project.id);
  });
  return null;
}

export function toggleFlag(tabId: string): void {
  updateCurrent((w) => ({
    ...w,
    flagged: w.flagged.includes(tabId) ? w.flagged.filter((id) => id !== tabId) : [...w.flagged, tabId],
  }));
}

/** Sends a tab from the current workspace to another one — or, with
 *  `shouldKeep`, copies it there and leaves it in this one too. */
function sendTabToWorkspace(tabId: string, targetName: string, shouldKeep: boolean): void {
  const key = currentWorkspaceKey();
  if (targetName === key) return;
  setWorkspaces((prev) => {
    const from = prev.find((w) => w.name === key);
    if (!from || !workspaceNamesOf(projects()).includes(targetName)) return prev;
    const withTarget = prev.some((w) => w.name === targetName) ? prev : [...prev, emptyWorkspace(targetName)];
    const to = withTarget.find((w) => w.name === targetName)!;
    const nextTo = addTabCopy(from, to, tabId);
    const nextFrom = shouldKeep ? from : removeFromWorkspace(from, (id) => id === tabId);
    return withTarget.map((w) => (w === from ? nextFrom : w === to ? nextTo : w));
  });
}

export const moveTabToWorkspace = (tabId: string, targetName: string): void => sendTabToWorkspace(tabId, targetName, false);
export const duplicateTabToWorkspace = (tabId: string, targetName: string): void => sendTabToWorkspace(tabId, targetName, true);

export function setWorkspaceColor(key: string, color: string | null): void {
  if (key !== DEFAULT_WORKSPACE) void usePlannerStore.getState().editProject(key, { colorHex: color });
}

export function switchWorkspace(name: string): void {
  if (workspaceNamesOf(projects()).includes(name)) setCurrentName(name);
}

/** Renames a workspace's project (never the default). Returns an error message when
 *  the new name is unusable, else null. */
export function renameWorkspace(key: string, newName: string): string | null {
  if (key === DEFAULT_WORKSPACE) return 'The default workspace can\'t be renamed';
  const trimmed = newName.trim();
  const names = workspaceNamesOf(projects());
  const labels = workspaceLabelsOf(projects());
  if (trimmed === labels[key]) return null;
  const error = workspaceNameError(names.filter((existing) => existing !== key).map((other) => labels[other]), trimmed);
  if (error) return error;
  void usePlannerStore.getState().editProject(key, { name: trimmed });
  return null;
}

/** Unpins a workspace's project (never the default) and falls back to the default.
 *  The project, its notes and its saved tabs are kept. */
export function deleteWorkspace(key: string): void {
  if (key === DEFAULT_WORKSPACE) return;
  const wasCurrent = currentWorkspaceKey() === key;
  void usePlannerStore.getState().pinProject(key, false);
  if (wasCurrent) setCurrentName(DEFAULT_WORKSPACE);
}
