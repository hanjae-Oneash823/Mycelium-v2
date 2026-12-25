import { X } from '@phosphor-icons/react';
import { openFolderInFileBrowser, openRelativePath } from '../app/navigation';
import { SettingsPage } from '../app/settings/SettingsPage';
import { SETTINGS_SECTIONS, useSettingsView } from '../app/settings/settingsViewStore';
import { setReadingMode, useViewStore } from '../app/viewStore';
import { useIsMainAgentShown } from '../agents/AgentSlot';
import { ClockStrip } from '../clock/ClockStrip';
import { ICON_SIZE } from '../design/icons';
import { HealthHabitsView } from '../health/HealthHabitsView';
import { LabView } from '../lab/LabView';
import { PlannerView } from '../planner/PlannerView';
import { titleFromPath } from '../vault/noteTitle';
import { toRelativePath } from '../vault/syncEngine';
import { useVaultFiles } from '../vault/vaultFilesStore';
import { ContentArea } from './ContentArea';
import { PageOverlay } from './PageOverlay';
import { SIDEBAR_TOGGLE_EASING, SIDEBAR_TOGGLE_MS, usePanelLayoutStore } from './panelLayoutStore';
import { PacketIconButton } from './SidebarPacket';
import { folderOf } from './tabItems';
import { TitleBarActions, TitleBreadcrumb } from './TitleBarContent';
import { ContentChromeStrip } from './WindowChrome';
import { useCurrentWorkspace } from './workspaceStore';

const closeSettings = () => useSettingsView.getState().close();

function SettingsTitle() {
  const section = useSettingsView((state) => state.section);
  return (
    <span className="text-sm text-fg-muted">
      <span className="text-fg-faint">Settings / </span>
      {SETTINGS_SECTIONS.find(({ id }) => id === section)?.label}
    </span>
  );
}

/** Folder and name of the focused tab. */
function TabTitle({ vaultRoot }: { vaultRoot: string }) {
  const openTabId = useCurrentWorkspace((workspace) => (workspace.tabs.includes(workspace.active) ? workspace.active : null));
  if (openTabId === null) return null;
  return <TitleBreadcrumb folderPath={folderOf(toRelativePath(vaultRoot, openTabId))} label={titleFromPath(openTabId)} onOpenFolder={openFolderInFileBrowser} />;
}

/** The strip along the top of the content: what is showing, and its actions. */
function ContentHeader({ vaultRoot }: { vaultRoot: string }) {
  const isSettingsOpen = useSettingsView((state) => state.isOpen);
  const isMainAgent = useIsMainAgentShown();
  const isReadingMode = useViewStore((state) => state.isReadingMode);
  return (
    <ContentChromeStrip
      left={isSettingsOpen ? <SettingsTitle /> : isMainAgent ? <span className="text-sm text-fg-muted">Agent</span> : <TabTitle vaultRoot={vaultRoot} />}
      right={
        isSettingsOpen ? (
          <PacketIconButton title="Close settings (Esc)" onClick={closeSettings}>
            <X size={ICON_SIZE.md} />
          </PacketIconButton>
        ) : (
          !isMainAgent && <TitleBarActions isReadingMode={isReadingMode} onToggleReadingMode={() => setReadingMode(!isReadingMode)} />
        )
      }
    />
  );
}

/** The clock strip, which focus mode hides. */
function ClockRow() {
  const isFocusMode = usePanelLayoutStore((state) => state.isFocusMode);
  return (
    // Collapses with the sidebars' slide timing instead of popping out.
    <div
      aria-hidden={isFocusMode}
      inert={isFocusMode}
      className="grid shrink-0"
      style={{ gridTemplateRows: isFocusMode ? '0fr' : '1fr', transition: `grid-template-rows ${SIDEBAR_TOGGLE_MS}ms ${SIDEBAR_TOGGLE_EASING}` }}
    >
      <div className="min-h-0 overflow-hidden">
        <ClockStrip />
      </div>
    </div>
  );
}

/** The full-page views that slide over whatever the content area shows. */
function PageOverlays({ vaultRoot }: { vaultRoot: string }) {
  const view = useViewStore((state) => state.view);
  const isSettingsOpen = useSettingsView((state) => state.isOpen);
  const noteCount = useVaultFiles((state) => state.allNotes?.length ?? 0);
  return (
    <>
      <PageOverlay isOpen={view === 'planner'}><PlannerView /></PageOverlay>
      <PageOverlay isOpen={view === 'health'}><HealthHabitsView /></PageOverlay>
      <PageOverlay isOpen={view === 'lab'}><LabView /></PageOverlay>
      <PageOverlay isOpen={isSettingsOpen}><SettingsPage vaultRoot={vaultRoot} noteCount={noteCount} onOpenFile={openRelativePath} /></PageOverlay>
    </>
  );
}

/** Everything between the two sidebars. */
export function MainColumn({ vaultRoot }: { vaultRoot: string }) {
  return (
    // isolate: PageOverlay's z-40 stays local, so the left-edge peek (z-35) draws over it.
    <div className="relative isolate flex h-full flex-col overflow-hidden">
      <ContentHeader vaultRoot={vaultRoot} />
      <ClockRow />
      <ContentArea vaultRoot={vaultRoot}>
        <PageOverlays vaultRoot={vaultRoot} />
      </ContentArea>
    </div>
  );
}
