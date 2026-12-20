import { useState } from 'react';
import { usePlannerStore } from '../planner/plannerStore';
import { pinnedProjects } from '../planner/sprintDerived';
import { projectColor } from '../planner/projectTree';
import { reorderIds } from './tabOrder';
import { useTabSession } from './useTabSession';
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
  splitOf,
  workspaceNameError,
  type Workspace,
} from './workspaces';

/** The current workspace's split views and the commands that change them. */
export interface SplitControls {
  splits: string[][];
  /** The panes shown with the focused tab, or null for a single view. */
  activeSplit: string[] | null;
  join: (draggedId: string, targetId: string) => void;
  openInto: (absolutePath: string, paneId: string) => void;
  leave: (tabId: string) => void;
  exit: (tabId: string) => void;
  reorderPanes: (draggedId: string, targetId: string, placeAfter: boolean) => void;
}

/** A workspace is the default one or a pinned project: each keeps its tabs under its key
 *  (`Workspace.name` holds 'default' or the project's id). An unpinned project's tabs stay
 *  saved, hidden, and come back if it is pinned again.
 *
 *  Owns every workspace's tabs plus which one is current. The tab commands
 *  (open/close/reorder) act on the current workspace; rename, move and
 *  delete act on all of them, so a note's tab follows it (or disappears with
 *  it) no matter which workspace it lives in. */
export function useWorkspaces(vaultRoot: string | null) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([emptyWorkspace(DEFAULT_WORKSPACE)]);
  const [currentName, setCurrentName] = useState(DEFAULT_WORKSPACE);
  // The saved focus is held back here rather than applied with the restored
  // tabs: mounting a note's editor at startup, before the note index has
  // loaded, crashed the web process. VaultReady applies it once notes exist.
  const [pendingActiveId, setPendingActiveId] = useState<string | null>(null);

  const projects = usePlannerStore((state) => state.projects);
  const addProject = usePlannerStore((state) => state.addProject);
  const editProject = usePlannerStore((state) => state.editProject);
  const pinProject = usePlannerStore((state) => state.pinProject);
  const pinned = pinnedProjects(projects);
  const names = [DEFAULT_WORKSPACE, ...pinned.map((project) => project.id)];
  const labels: Record<string, string> = Object.fromEntries([[DEFAULT_WORKSPACE, DEFAULT_WORKSPACE], ...pinned.map((project) => [project.id, project.name])]);
  // Until the planner has loaded nothing is pinned yet, so keep the saved choice rather than fall back.
  const currentKey = names.includes(currentName) || projects.length === 0 ? currentName : DEFAULT_WORKSPACE;
  const current = workspaces.find((workspace) => workspace.name === currentKey) ?? emptyWorkspace(currentKey);

  useTabSession({
    vaultRoot,
    workspaces,
    currentName: current.name,
    pendingActiveId,
    restoreWorkspaces: (restored, restoredName) => {
      const saved = restored.find((workspace) => workspace.name === restoredName);
      setWorkspaces(restored.map((w) => (w === saved ? { ...w, active: AGENT_TAB_ID } : w)));
      setCurrentName(restoredName);
      setPendingActiveId(saved && saved.active !== AGENT_TAB_ID ? saved.active : null);
    },
  });

  /** Applies to the current workspace, creating its tab state the first time it is used. */
  function updateCurrent(update: (workspace: Workspace) => Workspace) {
    setWorkspaces((prev) =>
      prev.some((workspace) => workspace.name === current.name)
        ? prev.map((workspace) => (workspace.name === current.name ? update(workspace) : workspace))
        : [...prev, update(emptyWorkspace(current.name))],
    );
  }

  function updateAll(update: (workspace: Workspace) => Workspace) {
    setWorkspaces((prev) => prev.map(update));
  }

  /** Opens a note's tab, focusing it if already open rather than duplicating it. */
  function openAbsolutePath(absolutePath: string) {
    updateCurrent((w) => ({
      ...w,
      tabs: w.tabs.includes(absolutePath) ? w.tabs : [...w.tabs, absolutePath],
      active: absolutePath,
    }));
  }

  /** Closes a tab in the current workspace. */
  function closeTab(tabId: string) {
    updateCurrent((w) => removeFromWorkspace(w, (id) => id === tabId));
  }

  /** Closes every tab in the current workspace . */
  function closeAllTabs() {
    updateCurrent((w) => removeFromWorkspace(w, () => true));
  }

  /** Removes matching tabs from every workspace — a deleted note or folder. */
  function removeTabsEverywhere(shouldRemove: (tabId: string) => boolean) {
    updateAll((w) => removeFromWorkspace(w, shouldRemove));
  }

  function renameTabId(oldId: string, newId: string) {
    updateAll((w) => remapWorkspace(w, (id) => (id === oldId ? newId : id)));
  }

  /** Remaps every tab under `oldAbsolutePrefix` (a moved or renamed folder)
   *  to the equivalent path under `newAbsolutePrefix`. */
  function remapTabsUnderFolder(oldAbsolutePrefix: string, newAbsolutePrefix: string) {
    const withSlash = `${oldAbsolutePrefix}/`;
    updateAll((w) =>
      remapWorkspace(w, (id) => (id.startsWith(withSlash) ? `${newAbsolutePrefix}/${id.slice(withSlash.length)}` : id)),
    );
  }

  /** Moves `draggedId` to sit next to `targetId` — after it when `placeAfter`
   *  is true, so dropping past the last tab can still reach the rightmost
   *  position. */
  function reorderTabs(draggedId: string, targetId: string, placeAfter: boolean) {
    updateCurrent((w) => ({ ...w, tabs: reorderIds(w.tabs, draggedId, targetId, placeAfter) }));
  }

  /** Drops `draggedId` into `targetId`'s split view (see joinSplit). */
  function joinTabs(draggedId: string, targetId: string) {
    updateCurrent((w) => joinSplit(w, draggedId, targetId));
  }

  /** Opens a note (if it isn't already) straight into `paneId`'s split view.
   *  A full split just opens it as a plain tab. */
  function openIntoSplit(absolutePath: string, paneId: string) {
    updateCurrent((w) => {
      const opened = w.tabs.includes(absolutePath) ? w : { ...w, tabs: [...w.tabs, absolutePath] };
      const joined = joinSplit(opened, absolutePath, paneId);
      return joined === opened ? { ...opened, active: absolutePath } : joined;
    });
  }

  function leaveTabSplit(tabId: string) {
    updateCurrent((w) => leaveSplit(w, tabId));
  }

  function exitTabSplit(tabId: string) {
    updateCurrent((w) => exitSplit(w, tabId));
  }

  function reorderSplitPanes(draggedId: string, targetId: string, placeAfter: boolean) {
    updateCurrent((w) => reorderPane(w, draggedId, targetId, placeAfter));
  }

  function setActiveTabId(tabId: string) {
    updateCurrent((w) => ({ ...w, active: tabId }));
  }

  /** Steps to the next/previous workspace (wrapping). Returns the new name,
   *  or null when there's nowhere to go. */
  function stepWorkspace(step: 1 | -1): string | null {
    if (names.length < 2) return null;
    const next = neighborWorkspaceName(names, current.name, step);
    setCurrentName(next);
    return next;
  }

  /** Creates a top-level pinned project and switches to it. Returns an error message
   *  when the name is unusable, else null. */
  function createWorkspace(name: string): string | null {
    const error = workspaceNameError(Object.values(labels), name);
    if (error) return error;
    void addProject({ name: name.trim(), isPinned: true }).then((project) => {
      if (project) setCurrentName(project.id);
    });
    return null;
  }

  function toggleFlag(tabId: string) {
    updateCurrent((w) => ({
      ...w,
      flagged: w.flagged.includes(tabId) ? w.flagged.filter((id) => id !== tabId) : [...w.flagged, tabId],
    }));
  }

  /** Sends a tab from the current workspace to another one — or, with
   *  `shouldKeep`, copies it there and leaves it in this one too. */
  function sendTabToWorkspace(tabId: string, targetName: string, shouldKeep: boolean) {
    if (targetName === current.name) return;
    setWorkspaces((prev) => {
      const from = prev.find((w) => w.name === current.name);
      if (!from || !names.includes(targetName)) return prev;
      const withTarget = prev.some((w) => w.name === targetName) ? prev : [...prev, emptyWorkspace(targetName)];
      const to = withTarget.find((w) => w.name === targetName)!;
      const nextTo = addTabCopy(from, to, tabId);
      const nextFrom = shouldKeep ? from : removeFromWorkspace(from, (id) => id === tabId);
      return withTarget.map((w) => (w === from ? nextFrom : w === to ? nextTo : w));
    });
  }

  const moveTabToWorkspace = (tabId: string, targetName: string) => sendTabToWorkspace(tabId, targetName, false);
  const duplicateTabToWorkspace = (tabId: string, targetName: string) => sendTabToWorkspace(tabId, targetName, true);

  function setWorkspaceColor(key: string, color: string | null) {
    if (key !== DEFAULT_WORKSPACE) void editProject(key, { colorHex: color });
  }

  function switchWorkspace(name: string) {
    if (names.includes(name)) setCurrentName(name);
  }

  /** Renames a workspace's project (never the default). Returns an error message when
   *  the new name is unusable, else null. */
  function renameWorkspace(key: string, newName: string): string | null {
    if (key === DEFAULT_WORKSPACE) return 'The default workspace can\'t be renamed';
    const trimmed = newName.trim();
    if (trimmed === labels[key]) return null;
    const error = workspaceNameError(names.filter((existing) => existing !== key).map((other) => labels[other]), trimmed);
    if (error) return error;
    void editProject(key, { name: trimmed });
    return null;
  }

  /** Unpins a workspace's project (never the default) and falls back to the default.
   *  The project, its notes and its saved tabs are kept. */
  function deleteWorkspace(key: string) {
    if (key === DEFAULT_WORKSPACE) return;
    void pinProject(key, false);
    if (current.name === key) setCurrentName(DEFAULT_WORKSPACE);
  }

  return {
    tabs: current.tabs,
    flaggedTabs: current.flagged,
    split: {
      splits: current.splits,
      activeSplit: splitOf(current, current.active),
      join: joinTabs,
      openInto: openIntoSplit,
      leave: leaveTabSplit,
      exit: exitTabSplit,
      reorderPanes: reorderSplitPanes,
    } satisfies SplitControls,
    toggleFlag,
    moveTabToWorkspace,
    duplicateTabToWorkspace,
    activeTabId: current.active,
    pendingActiveId,
    clearPendingActive: () => setPendingActiveId(null),
    setActiveTabId,
    openAbsolutePath,
    closeTab,
    closeAllTabs,
    removeTabsEverywhere,
    renameTabId,
    remapTabsUnderFolder,
    reorderTabs,
    workspaceNames: names,
    workspaceLabels: labels,
    workspaceColors: Object.fromEntries(names.map((key) => [key, key === DEFAULT_WORKSPACE ? null : projectColor(projects, key, '') || null])),
    setWorkspaceColor,
    currentWorkspace: current.name,
    stepWorkspace,
    switchWorkspace,
    renameWorkspace,
    createWorkspace,
    deleteWorkspace,
  };
}
