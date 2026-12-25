import { lazy, Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { AgentSlot, useIsMainAgentShown } from '../agents/AgentSlot';
import { createCanvas, createFolderAt, createNote, importPdfs, moveFolderInto, moveNote, renameFolderTo, revealFolder } from '../app/fileActions';
import { openIntoPane, openRelativePath } from '../app/navigation';
import { isPageOverlay, type AppView } from '../app/appView';
import { leaveView, useViewStore } from '../app/viewStore';
import { BubbleNavigatorView } from '../notes/BubbleNavigatorView';
import { mergePdfNotes } from '../pdf/pdfFiles';
import { StickyBoard } from '../sticky/StickyBoard';
import { titleFromPath } from '../vault/noteTitle';
import { useVaultFiles } from '../vault/vaultFilesStore';
import { flyCardToTab } from './flyToTab';
import { PANE_DROP_EVENT, type PaneDropDetail } from './paneContext';
import { SplitView } from './SplitView';
import { TabContent } from './TabContent';
import { useTabShortcuts } from './useTabShortcuts';
import { AGENT_TAB_ID, splitOf } from './workspaces';
import { reorderSplitPanes, setActiveTabId, useActiveRelativePath, useCurrentWorkspace } from './workspaceStore';

// three.js / react-three only load when a graph view first opens.
const GraphPanel = lazy(() => import('../graph/GraphPanel').then((m) => ({ default: m.GraphPanel })));
const Graph2DPanel = lazy(() => import('../graph/Graph2DPanel').then((m) => ({ default: m.Graph2DPanel })));

function openFromGraph(path: string): void {
  openRelativePath(path);
  leaveView();
}

function GraphView({ vaultRoot, is2D }: { vaultRoot: string; is2D: boolean }) {
  const activePath = useActiveRelativePath(vaultRoot);
  const Panel = is2D ? Graph2DPanel : GraphPanel;
  return (
    <Suspense fallback={null}>
      <Panel vaultRoot={vaultRoot} activePath={activePath} onSelect={openFromGraph} />
    </Suspense>
  );
}

function BubbleView({ vaultRoot }: { vaultRoot: string }) {
  const allNotes = useVaultFiles((state) => state.allNotes);
  const pdfNotes = useVaultFiles((state) => state.pdfNotes);
  const folderPaths = useVaultFiles((state) => state.folderPaths);
  // Not `treeAllNotes`: the bubbles use edit times, which that one doesn't keep current.
  const notes = useMemo(() => mergePdfNotes(allNotes ?? [], pdfNotes, false), [allNotes, pdfNotes]);
  return (
    <BubbleNavigatorView
      notes={notes}
      folderPaths={folderPaths}
      onSelectNote={(path, source) => {
        // Fly the bubble into its tab before the view switches away.
        flyCardToTab(source, `${vaultRoot}/${path}`);
        openRelativePath(path);
      }}
      onNewNote={(folderPath) => void createNote(folderPath || undefined)}
      onNewCanvas={(folderPath) => void createCanvas(folderPath || undefined)}
      onImportPdf={(folderPath) => void importPdfs(folderPath)}
      onCreateFolder={(relativePath) => void createFolderAt(relativePath)}
      onRevealInFinder={(folderPath) => void revealFolder(folderPath)}
      onRenameFolder={(folderPath, newName) => void renameFolderTo(folderPath, newName)}
      onMoveNote={(note, targetFolderPath) => void moveNote(note, targetFolderPath)}
      onMoveFolder={(folderPath, targetParentPath) => void moveFolderInto(folderPath, targetParentPath)}
    />
  );
}

/** The focused tab, alone or with the split it belongs to. */
function OpenTab({ vaultRoot }: { vaultRoot: string }) {
  const activeTabId = useCurrentWorkspace((workspace) => workspace.active);
  const activeSplit = useCurrentWorkspace((workspace) => splitOf(workspace, workspace.active));
  if (activeSplit) {
    return (
      <SplitView
        panes={activeSplit}
        focusedId={activeTabId}
        labelOf={titleFromPath}
        onFocus={setActiveTabId}
        onReorder={reorderSplitPanes}
        renderPane={(path) => <TabContent path={path} vaultRoot={vaultRoot} />}
      />
    );
  }
  return activeTabId === AGENT_TAB_ID ? null : <TabContent path={activeTabId} vaultRoot={vaultRoot} />;
}

function renderView(view: AppView | null, vaultRoot: string): ReactNode {
  switch (view) {
    case 'graph':
    case 'graph2D':
      return <GraphView vaultRoot={vaultRoot} is2D={view === 'graph2D'} />;
    case 'sticky':
      return <StickyBoard />;
    case 'bubble':
      return <BubbleView vaultRoot={vaultRoot} />;
    default:
      return <OpenTab vaultRoot={vaultRoot} />;
  }
}

/** The main view: the agents pane, a view that replaces the open tab, or the tab. `children` are drawn over it. */
export function ContentArea({ vaultRoot, children }: { vaultRoot: string; children: ReactNode }) {
  const isMainAgent = useIsMainAgentShown();
  // Planner, Health and Lab slide over the tab rather than replacing it, so opening one leaves this alone.
  const view = useViewStore((state) => (isPageOverlay(state.view) ? null : state.view));
  const contentRef = useRef<HTMLDivElement>(null);
  useTabShortcuts(contentRef);

  useEffect(() => {
    const onDrop = (event: Event) => openIntoPane((event as CustomEvent<PaneDropDetail>).detail);
    window.addEventListener(PANE_DROP_EVENT, onDrop);
    return () => window.removeEventListener(PANE_DROP_EVENT, onDrop);
  }, []);

  return (
    <div ref={contentRef} className={`relative min-h-0 flex-1 ${isMainAgent ? 'bg-bg' : ''}`}>
      {isMainAgent ? <AgentSlot isActive className="flex h-full min-w-0 flex-col" /> : renderView(view, vaultRoot)}
      {children}
    </div>
  );
}
