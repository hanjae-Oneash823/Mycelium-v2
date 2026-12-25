import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AgentSlot, useIsMainAgentShown } from '../agents/AgentSlot';
import { openRelativePath } from '../app/navigation';
import { useSettingsStore } from '../app/settings/settingsStore';
import { BacklinksPanel } from '../notes/BacklinksPanel';
import { DeleteConfirm } from '../notes/DeleteConfirm';
import { FilePanel } from '../notes/FilePanel';
import { TagBrowser } from '../notes/TagBrowser';
import { TocPanel } from '../notes/TocPanel';
import { UnresolvedLinksPanel } from '../notes/UnresolvedLinksPanel';
import { notePathForPdf } from '../pdf/pdfFiles';
import { SearchPanel } from '../search/SearchPanel';
import { TerminalPane } from '../terminal/TerminalPane';
import { refreshNotes, setSelectedTag, useVaultFiles } from '../vault/vaultFilesStore';
import { RIGHT_PANEL_LAYERS, usePanelLayoutStore } from './panelLayoutStore';
import { RightPanelHeader } from './RightPanel';
import { Sidebar } from './Sidebar';
import { SidebarPacket } from './SidebarPacket';
import { AGENT_TAB_ID } from './workspaces';
import { useActiveRelativePath, useCurrentWorkspace } from './workspaceStore';

const saveWidth = (px: number) => void useSettingsStore.getState().setSidebarWidthRight(px);

function SearchLayer({ vaultRoot }: { vaultRoot: string }) {
  const allNotes = useVaultFiles((state) => state.allNotes);
  const pdfNotes = useVaultFiles((state) => state.pdfNotes);
  const activePath = useActiveRelativePath(vaultRoot);
  const files = useMemo(() => [...(allNotes ?? []), ...pdfNotes], [allNotes, pdfNotes]);
  return (
    <SidebarPacket title="Search" isFill>
      <SearchPanel vaultRoot={vaultRoot} files={files} activePath={activePath} onSelect={openRelativePath} />
    </SidebarPacket>
  );
}

function LinksLayer({ vaultRoot }: { vaultRoot: string }) {
  const activePath = useCurrentWorkspace((workspace) => (workspace.active === AGENT_TAB_ID ? null : workspace.active));
  const relativePath = useActiveRelativePath(vaultRoot);
  // A PDF's links are those of the note fused to it.
  const noteId = useVaultFiles((state) => {
    const notePath = relativePath !== null && state.pdfNotes.some((pdf) => pdf.path === relativePath) ? notePathForPdf(relativePath) : relativePath;
    return state.allNotes?.find((note) => note.path === notePath)?.id ?? null;
  });
  const selectedTag = useVaultFiles((state) => state.selectedTag);
  return (
    <>
      {/* A long outline scrolls inside its own cap instead of pushing the link panels off-screen. */}
      <div className="sidebar-scroll flex max-h-[40%] shrink-0 flex-col overflow-y-auto">
        <TocPanel activePath={activePath} />
      </div>
      <BacklinksPanel vaultRoot={vaultRoot} noteId={noteId} onSelect={openRelativePath} />
      <UnresolvedLinksPanel vaultRoot={vaultRoot} onSelect={openRelativePath} onChanged={() => void refreshNotes()} />
      {/* Tags take the leftover height, but never shrink below a usable list
          when the two link panels above are long. */}
      <div className="flex min-h-40 flex-1 flex-col">
        <SidebarPacket title="Tags" isFill>
          <TagBrowser vaultRoot={vaultRoot} selectedTag={selectedTag} onSelectTag={setSelectedTag} />
        </SidebarPacket>
      </div>
    </>
  );
}

function FileErrorNote() {
  const fileError = useVaultFiles((state) => state.fileError);
  if (!fileError) return null;
  return (
    <span role="alert" className="text-accent-link-broken" style={{ fontSize: 'var(--font-size-xs)' }}>
      [{fileError}]
    </span>
  );
}

/** The right panel: one layer at a time, picked in its header. */
export const RightSidebar = memo(function RightSidebar({ vaultRoot }: { vaultRoot: string }) {
  const activeRightLayer = usePanelLayoutStore((state) => state.activeRightLayer);
  const isMainAgent = useIsMainAgentShown();
  // Slide in from the side the picked tab is on (right-panel tabs read left to right).
  const previousLayerRef = useRef(activeRightLayer);
  const layerDirection =
    Math.sign(RIGHT_PANEL_LAYERS.indexOf(activeRightLayer) - RIGHT_PANEL_LAYERS.indexOf(previousLayerRef.current)) || 1;
  useEffect(() => {
    previousLayerRef.current = activeRightLayer;
  }, [activeRightLayer]);
  const layerEnterStyle = { '--layer-from': `${layerDirection * 14}px` } as CSSProperties;
  // The terminal spawns on the first visit to its layer, then stays mounted
  // (hidden) so its shell and scrollback survive switching layers.
  const [hasOpenedTerminal, setHasOpenedTerminal] = useState(false);
  useEffect(() => {
    if (activeRightLayer === 'terminal') setHasOpenedTerminal(true);
  }, [activeRightLayer]);

  return (
    <Sidebar side="right" onResizeEnd={saveWidth}>
      <RightPanelHeader />
      {/* Keyed by layer: switching remounts this wrapper, replaying the slide-in
          from the side of the tab that was picked (see .layer-enter). */}
      {activeRightLayer !== 'terminal' && activeRightLayer !== 'agents' && (
        <div key={activeRightLayer} className="layer-enter sidebar-scroll flex min-h-0 flex-1 flex-col overflow-y-auto" style={layerEnterStyle}>
          {activeRightLayer === 'files' && <FilePanel vaultRoot={vaultRoot} />}
          {activeRightLayer === 'search' && <SearchLayer vaultRoot={vaultRoot} />}
          {activeRightLayer === 'links' && <LinksLayer vaultRoot={vaultRoot} />}
        </div>
      )}
      {(hasOpenedTerminal || activeRightLayer === 'terminal') && (
        // Hidden↔shown restarts the CSS animation, so the terminal slides in too.
        <div className={activeRightLayer === 'terminal' ? 'layer-enter flex min-h-0 flex-1 flex-col' : 'hidden'} style={layerEnterStyle}>
          <TerminalPane vaultRoot={vaultRoot} isActive={activeRightLayer === 'terminal'} />
        </div>
      )}
      <AgentSlot
        isActive={!isMainAgent}
        className={!isMainAgent && activeRightLayer === 'agents' ? 'layer-enter flex min-h-0 flex-1 flex-col' : 'hidden'}
        style={layerEnterStyle}
      />
      <DeleteConfirm />
      <FileErrorNote />
    </Sidebar>
  );
});
