import { useAgentSessions, type AgentProvider } from '../agents/agentSessions';
import { usePanelLayoutStore } from '../layout/panelLayoutStore';
import type { PaneDropDetail } from '../layout/paneContext';
import { AGENT_TAB_ID } from '../layout/workspaces';
import { joinTabs, openAbsolutePath, openIntoSplit, setActiveTabId } from '../layout/workspaceStore';
import { pdfPathForNote } from '../pdf/pdfFiles';
import { TRASH_FOLDER } from '../vault/trash';
import { useVaultFiles } from '../vault/vaultFilesStore';
import { useVaultStore } from '../vault/vaultStore';
import { useSettingsView } from './settings/settingsViewStore';
import { leaveView, leaveViewForFile, setDock } from './viewStore';

/** Picking a tab leaves any full-area view (graphs, sticky board) — with
 *  the tab list always visible in the sidebar, a click there has to land on
 *  that tab's content, not stay behind the view. */
export function selectTab(tabId: string): void {
  useSettingsView.getState().close();
  leaveView();
  setActiveTabId(tabId);
}

/** Joining shows the split, so leave any full-area view like a tab click does. */
export function joinAndShow(draggedId: string, targetId: string): void {
  joinTabs(draggedId, targetId);
  selectTab(draggedId);
}

/** A note fused to a PDF (search, backlinks, wikilinks all land here by
 *  the note's path) opens as that PDF's view instead. */
function resolveFusedPdf(relativePath: string): string {
  const pdfPath = relativePath.endsWith('.md') ? pdfPathForNote(relativePath) : null;
  return pdfPath && useVaultFiles.getState().pdfNotes.some((pdf) => pdf.path === pdfPath) ? pdfPath : relativePath;
}

const absolute = (relativePath: string): string => `${useVaultStore.getState().vaultRoot}/${relativePath}`;

/** Opens a vault file in a tab, from a list, link or search result. */
export function openRelativePath(relativePath: string): void {
  leaveViewForFile();
  openAbsolutePath(absolute(resolveFusedPdf(relativePath)));
}

/** A note dropped from the file tree onto a split pane joins that split. */
export function openIntoPane({ path, paneId }: PaneDropDetail): void {
  openIntoSplit(absolute(resolveFusedPdf(path)), paneId);
}

/** Opens the right panel's file browser on a vault-relative folder. */
export function openFolderInFileBrowser(folderPath: string): void {
  const layout = usePanelLayoutStore.getState();
  layout.setBrowserPath(folderPath);
  layout.setFilesView('browser');
  layout.setRightLayer('files');
  if (!layout.isRightSidebarOpen) layout.toggleSidebar('right');
}

/** Shows the folder containing a tab's file in the right panel's file browser. */
export function openTabInFileBrowser(tabId: string): void {
  const prefix = absolute('');
  const relative = tabId.startsWith(prefix) ? tabId.slice(prefix.length) : tabId;
  openFolderInFileBrowser(relative.split('/').slice(0, -1).join('/'));
}

/** Opens the right panel's file browser on the bin. */
export function openTrash(): void {
  openFolderInFileBrowser(TRASH_FOLDER);
}

export function selectAgent(): void {
  setDock(null);
  selectTab(AGENT_TAB_ID);
}

export function openNewAgentChat(provider: AgentProvider): void {
  selectAgent();
  useAgentSessions.getState().showNewChat(provider);
}
