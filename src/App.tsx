import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { AgentsHost } from './agents/AgentSlot';
import { AppEffects } from './app/AppEffects';
import { requestEmptyTrash } from './app/fileActions';
import { VaultPicker } from './app/firstRun/VaultPicker';
import { openTrash } from './app/navigation';
import { useSettingsStore } from './app/settings/settingsStore';
import { AppShell } from './layout/AppShell';
import { LeftSidebar } from './layout/LeftSidebar';
import { MainColumn } from './layout/MainColumn';
import { usePanelLayoutStore } from './layout/panelLayoutStore';
import { RightSidebar } from './layout/RightSidebar';
import { StatusBar } from './layout/StatusBar';
import { useTabSession } from './layout/useTabSession';
import { WindowChrome } from './layout/WindowChrome';
import { workspaceAccent } from './layout/workspaces';
import { switchWorkspace, useWorkspaceColor, useWorkspaceColors, useWorkspaceKey, useWorkspaceLabels, useWorkspaceNames } from './layout/workspaceStore';
import { isInTrash } from './vault/trash';
import { useVaultFiles } from './vault/vaultFilesStore';
import { useVaultStore } from './vault/vaultStore';

/** Saves and restores the open tabs. Draws nothing, so a tab change re-renders only this. */
function TabSession({ vaultRoot }: { vaultRoot: string | null }) {
  useTabSession(vaultRoot);
  return null;
}

/** The window's outer element, carrying the current workspace's accent color. */
function WorkspaceFrame({ children }: { children: ReactNode }) {
  const color = useWorkspaceColor();
  return (
    <div className="flex h-full flex-col" style={{ '--workspace-accent': workspaceAccent(color) } as CSSProperties}>
      {children}
    </div>
  );
}

function Chrome() {
  return (
    <WindowChrome
      workspacePicker={{
        names: useWorkspaceNames(),
        labels: useWorkspaceLabels(),
        current: useWorkspaceKey(),
        colors: useWorkspaceColors(),
        onSelect: switchWorkspace,
      }}
    />
  );
}

function Footer({ vaultRoot }: { vaultRoot: string }) {
  const noteCount = useVaultFiles((state) => state.allNotes?.length ?? 0);
  const trashCount = useVaultFiles((state) => state.treeNotes.filter((note) => isInTrash(note.path)).length);
  return <StatusBar vaultRoot={vaultRoot} noteCount={noteCount} trashCount={trashCount} onOpenTrash={openTrash} onEmptyTrash={requestEmptyTrash} />;
}

/** The window once a vault is open. Holds no state: each part reads its own data from the stores. */
function VaultReady({ vaultRoot }: { vaultRoot: string }) {
  return (
    <AppShell
      sidebar={<LeftSidebar vaultRoot={vaultRoot} />}
      inspector={<RightSidebar vaultRoot={vaultRoot} />}
      statusBar={<Footer vaultRoot={vaultRoot} />}
    >
      {/* Before both slots: the chats' layout effects must run before the pane is moved between them. */}
      <AgentsHost vaultRoot={vaultRoot} />
      <MainColumn vaultRoot={vaultRoot} />
      <AppEffects vaultRoot={vaultRoot} />
    </AppShell>
  );
}

function App() {
  const vaultRoot = useVaultStore((state) => state.vaultRoot);
  const status = useVaultStore((state) => state.status);

  useEffect(() => {
    void useVaultStore.getState().initFromConfig();
    void useSettingsStore.getState().initFromConfig();
    usePanelLayoutStore.getState().initFromConfig().catch((error: unknown) => {
      console.error('Failed to restore panel layout', error);
    });
  }, []);

  // Cmd+S toggles the left panel; Cmd+D the right; Cmd+. focus mode. Matched on `code`, not `key`.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.metaKey && !event.altKey && !event.shiftKey && !event.ctrlKey && (event.code === 'KeyS' || event.code === 'KeyD')) {
        event.preventDefault();
        if (!event.repeat) usePanelLayoutStore.getState().toggleSidebar(event.code === 'KeyS' ? 'left' : 'right');
        return;
      }
      if (event.metaKey && !event.altKey && !event.shiftKey && !event.ctrlKey && event.code === 'Period') {
        event.preventDefault();
        if (!event.repeat) usePanelLayoutStore.getState().toggleFocusMode();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <WorkspaceFrame>
      <Chrome />
      <div className="min-h-0 flex-1">
        {status === 'loading' && !vaultRoot ? (
          <main className="flex h-full flex-col items-center justify-center">
            <span className="text-fg-muted tracking-menu uppercase" style={{ fontSize: 'var(--font-size-sm)' }}>
              loading…
            </span>
          </main>
        ) : !vaultRoot ? (
          <VaultPicker />
        ) : (
          <VaultReady vaultRoot={vaultRoot} />
        )}
      </div>
      <TabSession vaultRoot={vaultRoot} />
    </WorkspaceFrame>
  );
}

export default App;
