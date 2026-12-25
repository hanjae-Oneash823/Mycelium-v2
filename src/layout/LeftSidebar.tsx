import { memo, useMemo, type CSSProperties } from 'react';
import { AnimatePresence } from 'framer-motion';
import { FilePdf, Stack, X } from '@phosphor-icons/react';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useIsMainAgentShown } from '../agents/AgentSlot';
import { createCanvas, createDocument, createFolderAt, createNote, importPdfs, renameFolderTo, renameTabFile } from '../app/fileActions';
import { joinAndShow, openNewAgentChat, openRelativePath, openTabInFileBrowser, selectAgent, selectTab } from '../app/navigation';
import { useSettingsStore } from '../app/settings/settingsStore';
import { leaveStickyBoard, setDock, toggleView, useViewStore } from '../app/viewStore';
import { CanvasesDock } from '../canvas/CanvasesDock';
import { ICON_SIZE } from '../design/icons';
import { ImportedPdfsDock } from '../pdf/ImportedPdfsDock';
import { isInTrash } from '../vault/trash';
import { useVaultFiles } from '../vault/vaultFilesStore';
import { CloseAllTabsButton } from './CloseAllTabsButton';
import { DockPopup } from './DockPopup';
import { flyCardToTab } from './flyToTab';
import { PlannerArea } from './PlannerArea';
import { Sidebar } from './Sidebar';
import { SidebarNav } from './SidebarNav';
import { PacketIconButton, SidebarPacket } from './SidebarPacket';
import { TabBar } from './TabBar';
import { animateCloseAll } from './tabCloseAnimation';
import { buildTabItems } from './tabItems';
import { WorkspacePan } from './WorkspacePan';
import { workspaceAccent, workspacePanelTint } from './workspaces';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import {
  closeAllTabs, closeTab, createWorkspace, deleteWorkspace, duplicateTabToWorkspace, exitTabSplit, leaveTabSplit, moveTabToWorkspace, renameWorkspace,
  reorderTabs, setWorkspaceColor, stepWorkspace, toggleFlag, useActiveRelativePath, useCurrentWorkspace, useWorkspaceColor, useWorkspaceColors,
  useWorkspaceKey, useWorkspaceLabels, useWorkspaceNames,
} from './workspaceStore';

const saveWidth = (px: number) => void useSettingsStore.getState().setSidebarWidthLeft(px);
const closeDock = () => setDock(null);

function stepFromSidebar(step: 1 | -1): void {
  leaveStickyBoard();
  stepWorkspace(step);
}

function createFromSidebar(name: string): string | null {
  const error = createWorkspace(name);
  if (!error) leaveStickyBoard();
  return error;
}

function Switcher() {
  return (
    <WorkspaceSwitcher
      names={useWorkspaceNames()}
      labels={useWorkspaceLabels()}
      current={useWorkspaceKey()}
      onStep={stepFromSidebar}
      onCreate={createFromSidebar}
      colors={useWorkspaceColors()}
      onColor={setWorkspaceColor}
      onRename={renameWorkspace}
      onDelete={deleteWorkspace}
    />
  );
}

function Nav() {
  const view = useViewStore((state) => state.view);
  const isPdfsOpen = useViewStore((state) => state.dock === 'pdfs');
  return (
    <SidebarNav
      isHealthActive={view === 'health'}
      onToggleHealth={() => toggleView('health')}
      isLabActive={view === 'lab'}
      onToggleLab={() => toggleView('lab')}
      isPdfsOpen={isPdfsOpen}
      onTogglePdfs={() => setDock(isPdfsOpen ? null : 'pdfs')}
      isAgentActive={useIsMainAgentShown()}
      onSelectAgent={selectAgent}
      onNewAgentChat={openNewAgentChat}
      isStickyMode={view === 'sticky'}
      onToggleStickyMode={() => toggleView('sticky')}
      isBubbleMode={view === 'bubble'}
      onToggleBubbleMode={() => toggleView('bubble')}
    />
  );
}

/** TabBar's handlers; none depends on what is showing, so the list never re-renders for them. */
const TAB_HANDLERS = {
  onSelect: selectTab,
  onClose: closeTab,
  onToggleFlag: toggleFlag,
  onRenameTab: renameTabFile,
  onMoveToWorkspace: moveTabToWorkspace,
  onDuplicateToWorkspace: duplicateTabToWorkspace,
  onRevealInFinder: (tabId: string) => void revealItemInDir(tabId),
  onOpenInFileBrowser: openTabInFileBrowser,
  onReorder: reorderTabs,
  onJoin: joinAndShow,
  onLeaveSplit: leaveTabSplit,
  onExitSplit: exitTabSplit,
  onNewNote: (path: string) => void createNote(path),
  onNewCanvas: (path: string) => void createCanvas(path),
  onNewDocument: (path: string) => void createDocument(path),
  onImportPdf: (path: string) => void importPdfs(path),
  onNewSubfolder: (path: string) => void createFolderAt(path),
  onRenameFolder: (folderPath: string, newName: string) => void renameFolderTo(folderPath, newName),
  onOpenNote: openRelativePath,
};

const closeAll = () => void animateCloseAll().then(closeAllTabs);

const Tabs = memo(function Tabs({ vaultRoot }: { vaultRoot: string }) {
  const tabs = useCurrentWorkspace((workspace) => workspace.tabs);
  const flagged = useCurrentWorkspace((workspace) => workspace.flagged);
  const splits = useCurrentWorkspace((workspace) => workspace.splits);
  const activeTabId = useCurrentWorkspace((workspace) => workspace.active);
  const workspace = useWorkspaceKey();
  const names = useWorkspaceNames();
  const labels = useWorkspaceLabels();
  const notes = useVaultFiles((state) => state.treeAllNotes);
  const folderPaths = useVaultFiles((state) => state.folderPaths);
  const isDockOpen = useViewStore((state) => state.dock !== null);
  const items = useMemo(() => buildTabItems(tabs, flagged, notes, vaultRoot), [tabs, flagged, notes, vaultRoot]);
  const otherWorkspaces = useMemo(() => names.filter((key) => key !== workspace).map((key) => ({ key, label: labels[key] ?? key })), [names, workspace, labels]);

  return (
    <SidebarPacket title="< Tabs >" isFill actions={<CloseAllTabsButton isDisabled={tabs.length === 0} onConfirm={closeAll} />}>
      <WorkspacePan names={names} current={workspace}>
        <TabBar
          {...TAB_HANDLERS}
          tabs={items}
          workspace={workspace}
          activeTabId={activeTabId}
          vaultRoot={vaultRoot}
          otherWorkspaces={otherWorkspaces}
          splits={splits}
          folderPaths={folderPaths}
          allNotes={notes}
          // Run the scroll container out to the panel's edge (packet's
          // px-1.5 + panel's px-2 = 14px) so its scrollbar sits flush; the
          // padding is less than that, so cards sit closer to the
          // scrollbar than the panel padding alone would put them.
          // The left side pulls out by the packet's px-1.5 (-ml-1.5), so the
          // cards line up with the panel's own edge instead of sitting 14px in.
          // Its scrollbar would show beside the imported-PDFs popup that covers it.
          className={`sidebar-scroll -ml-1.5 -mr-3.5 min-h-0 flex-1 pr-2.5 ${isDockOpen ? '!overflow-y-hidden' : ''}`}
        />
      </WorkspacePan>
    </SidebarPacket>
  );
});

/** Opens a dock's card as a tab, flying it there. */
function openFromDock(vaultRoot: string, path: string, source?: Element | null): void {
  // Captured before the popup starts fading.
  if (source) flyCardToTab(source, `${vaultRoot}/${path}`);
  closeDock();
  openRelativePath(path);
}

function PdfsDockList({ vaultRoot }: { vaultRoot: string }) {
  const pdfs = useVaultFiles((state) => state.pdfNotes);
  const activePath = useActiveRelativePath(vaultRoot);
  return <ImportedPdfsDock pdfs={pdfs} activePath={activePath} onSelect={(path, source) => openFromDock(vaultRoot, path, source)} />;
}

function CanvasesDockList({ vaultRoot }: { vaultRoot: string }) {
  const allNotes = useVaultFiles((state) => state.allNotes);
  const activePath = useActiveRelativePath(vaultRoot);
  const canvases = useMemo(() => (allNotes ?? []).filter((note) => note.isCanvas && !isInTrash(note.path)), [allNotes]);
  return <CanvasesDock canvases={canvases} activePath={activePath} onSelect={(path, source) => openFromDock(vaultRoot, path, source)} />;
}

/** The list popups that cover the tabs, one at a time. */
const Docks = memo(function Docks({ vaultRoot }: { vaultRoot: string }) {
  const dock = useViewStore((state) => state.dock);
  return (
    <AnimatePresence>
      {dock === 'pdfs' && (
        <DockPopup key="imported-pdfs">
          <SidebarPacket
            title="Imported PDFs"
            isFill
            actions={
              <>
                <PacketIconButton title="import pdf" onClick={() => void importPdfs('')}>
                  <FilePdf size={ICON_SIZE.md} />
                </PacketIconButton>
                <PacketIconButton title="close" onClick={closeDock}>
                  <X size={ICON_SIZE.md} />
                </PacketIconButton>
              </>
            }
          >
            <PdfsDockList vaultRoot={vaultRoot} />
          </SidebarPacket>
        </DockPopup>
      )}
      {dock === 'canvases' && (
        <DockPopup key="canvases">
          <SidebarPacket
            title="Canvases"
            isFill
            actions={
              <>
                <PacketIconButton title="new canvas" onClick={() => void createCanvas()}>
                  <Stack size={ICON_SIZE.md} />
                </PacketIconButton>
                <PacketIconButton title="close" onClick={closeDock}>
                  <X size={ICON_SIZE.md} />
                </PacketIconButton>
              </>
            }
          >
            <CanvasesDockList vaultRoot={vaultRoot} />
          </SidebarPacket>
        </DockPopup>
      )}
    </AnimatePresence>
  );
});

function Planner() {
  const isActive = useViewStore((state) => state.view === 'planner');
  return <PlannerArea isActive={isActive} onToggle={() => toggleView('planner')} />;
}

/** The left panel: workspace switcher, navigation, tabs and the planner's corner. */
export function LeftSidebar({ vaultRoot }: { vaultRoot: string }) {
  const color = useWorkspaceColor();
  return (
    <Sidebar side="left" background={workspacePanelTint(color)} onResizeEnd={saveWidth} onSwipe={stepFromSidebar}>
      <Switcher />
      <div className="-mt-2.5">
        <Nav />
      </div>
      {/* Positioned so the imported-PDFs popup can overlay exactly the tabs list. */}
      <div className="relative flex min-h-0 flex-1 flex-col" style={{ '--tree-line-active': workspaceAccent(color) } as CSSProperties}>
        <Tabs vaultRoot={vaultRoot} />
        <Docks vaultRoot={vaultRoot} />
      </div>
      <div className="relative -mt-4">
        <Planner />
      </div>
    </Sidebar>
  );
}
