import { useEffect, useRef } from 'react';
import { useFileSearcherNoteListener } from '../fileSearcher/useFileSearcherNoteListener';
import { useGlobalFileSearcherShortcut } from '../fileSearcher/useGlobalFileSearcherShortcut';
import { useHabitStore } from '../health/habitStore';
import { useSleepStore } from '../health/sleepStore';
import { kindOfPath } from '../layout/tabItems';
import { applyPendingActive, renameTabId, useCurrentWorkspace, useWorkspaceKey, useWorkspaceStore } from '../layout/workspaceStore';
import { useOpenNoteStats } from '../notes/useOpenNoteStats';
import { usePlannerStore } from '../planner/plannerStore';
import { useSessionStore } from '../planner/sessionStore';
import { useStickyStore } from '../sticky/stickyStore';
import { useGlobalCaptureShortcut } from '../sticky/useGlobalCaptureShortcut';
import { refreshNotes, setFileError, useVaultFiles } from '../vault/vaultFilesStore';
import { onExternalRename, useVaultStore } from '../vault/vaultStore';
import { createNote } from './fileActions';
import { openRelativePath } from './navigation';
import { useSettingsView } from './settings/settingsViewStore';
import { setDock, toggleView, useViewStore } from './viewStore';

/** The finder popup spells the vault root as '', createNote as no folder at all. */
function createNoteFromFinder(folderPath: string): void {
  createNote(folderPath || undefined).catch(setFileError);
}

/** Loads each per-vault store when a vault opens. */
function useVaultData(vaultRoot: string): void {
  useEffect(() => {
    void useStickyStore.getState().load(vaultRoot);
    // Planner data lives in <vault>/.auxin/planner.sqlite. The planner store loads
    // first because loading it also tops up routine nodes the session log refers to.
    void usePlannerStore.getState().load(vaultRoot).then(() => useSessionStore.getState().load(vaultRoot));
    // Habits and sleep live in <vault>/.auxin/health.sqlite.
    void useHabitStore.getState().load(vaultRoot);
    void useSleepStore.getState().load(vaultRoot);
  }, [vaultRoot]);
}

/** Keeps the file lists in step with the vault and the tag filter. */
function useFileLists(vaultRoot: string): void {
  const selectedTag = useVaultFiles((state) => state.selectedTag);
  const noteListVersion = useVaultStore((state) => state.noteListVersion);

  // A watcher bump from saving a note skips the disk walks; a tag switch or vault change does a full refresh.
  const lastRefreshKeyRef = useRef('');
  useEffect(() => {
    const key = `${vaultRoot}\0${selectedTag}`;
    const isSyncOnly = lastRefreshKeyRef.current === key;
    lastRefreshKeyRef.current = key;
    void refreshNotes(isSyncOnly && useVaultStore.getState().wasContentOnlyChange);
  }, [vaultRoot, selectedTag, noteListVersion]);
}

/** Restored focus: applied only once the note index has loaded (see `pendingActiveId`). */
function usePendingFocus(): void {
  const isPending = useWorkspaceStore((state) => state.pendingActiveId !== null);
  const hasNotes = useVaultFiles((state) => state.allNotes !== null);
  useEffect(() => {
    if (isPending && hasNotes) applyPendingActive();
  }, [isPending, hasNotes]);
}

/** Anything that changes what the content area shows leaves Settings, which would otherwise cover it. */
function useSettingsAutoClose(): void {
  const activeTabId = useCurrentWorkspace((workspace) => workspace.active);
  const workspaceKey = useWorkspaceKey();
  const view = useViewStore((state) => state.view);
  useEffect(() => {
    useSettingsView.getState().close();
  }, [activeTabId, workspaceKey, view]);
}

/** Cmd+P toggles the Planner, Cmd+H Health & Habits, Cmd+, Settings. Matched on `code` (layout-independent) and with
 *  preventDefault so the webview never treats it as Print. Cmd+Opt/Shift+P is left alone. */
function useViewShortcuts(): void {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!event.metaKey || event.altKey || event.shiftKey || event.ctrlKey || !['KeyP', 'KeyH', 'Comma'].includes(event.code)) return;
      event.preventDefault();
      if (event.code === 'Comma') useSettingsView.getState().toggle();
      else if (event.code === 'KeyP') toggleView('planner');
      else toggleView('health');
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const isDockOpen = useViewStore((state) => state.dock !== null);
  useEffect(() => {
    if (!isDockOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setDock(null);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDockOpen]);
}

/** The open vault's background work, in a component that draws nothing: whatever it subscribes to re-renders only this. */
export function AppEffects({ vaultRoot }: { vaultRoot: string }) {
  useSettingsAutoClose();
  useViewShortcuts();
  useGlobalCaptureShortcut();
  useGlobalFileSearcherShortcut();
  useFileSearcherNoteListener(openRelativePath, createNoteFromFinder);
  useFileLists(vaultRoot);
  // Tabs follow a file an agent (or Finder) renamed.
  useEffect(() => onExternalRename(({ from, to }) => renameTabId(from, to)), []);
  useVaultData(vaultRoot);
  usePendingFocus();
  const tabs = useCurrentWorkspace((workspace) => workspace.tabs);
  useOpenNoteStats(tabs.filter((id) => kindOfPath(id) === 'note'));
  return null;
}
