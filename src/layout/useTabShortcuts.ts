import { useEffect, type RefObject } from 'react';
import { selectTab } from '../app/navigation';
import { leaveView } from '../app/viewStore';
import { useVaultFiles } from '../vault/vaultFilesStore';
import { useVaultStore } from '../vault/vaultStore';
import { panTabContent, type PanDirection } from './panTransition';
import { buildTabGroupTree, flattenTabGroups, sidebarTabOrder } from './tabGroups';
import { buildTabItems } from './tabItems';
import { splitOf } from './workspaces';
import { currentWorkspace, hasOtherWorkspaces, stepWorkspace } from './workspaceStore';

/** Passed to flattenTabGroups when computing the keyboard-shortcut tab
 *  order — always "nothing collapsed" so a tab stays reachable by shortcut
 *  even while its group is visually collapsed in the sidebar. */
const EMPTY_COLLAPSED_PATHS = new Set<string>();

/** The current workspace's stops, in the sidebar's grouped order. A split is one stop —
 *  its row sits above the folder groups, entered at its first pane. */
function tabStops(): string[] {
  const { tabs, flagged, splits } = currentWorkspace();
  const items = buildTabItems(tabs, flagged, useVaultFiles.getState().treeAllNotes, useVaultStore.getState().vaultRoot ?? '');
  const rows = flattenTabGroups(buildTabGroupTree(items), EMPTY_COLLAPSED_PATHS);
  return sidebarTabOrder(rows.flatMap((row) => (row.kind === 'tab' ? [row.tab.id] : [])), splits);
}

/** Cmd+1..9 jumps to that tab (Cmd+1 is always Agent); Cmd+Up/Down cycles to the previous/next tab, wrapping at the
 *  ends; Cmd+Left/Right steps through the workspaces, taking over the editor's "cursor to line start/end" chord, by
 *  request. Matched on `code` so all are layout-independent; Cmd+Opt+<key> is left alone.
 *  `contentRef` is the content area the tab moves pan (see panTransition.ts). */
export function useTabShortcuts(contentRef: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const pan = (direction: PanDirection) => {
      if (contentRef.current) panTabContent(contentRef.current, direction);
    };

    function handleKeyDown(event: KeyboardEvent) {
      if (!event.metaKey || event.altKey) return;

      if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
        if (!hasOtherWorkspaces()) return;
        event.preventDefault();
        leaveView();
        stepWorkspace(event.code === 'ArrowRight' ? 1 : -1);
        return;
      }

      const isDigit = /^Digit[1-9]$/.test(event.code);
      if (!isDigit && event.code !== 'ArrowUp' && event.code !== 'ArrowDown') return;
      const stops = tabStops();
      const workspace = currentWorkspace();
      const currentStop = splitOf(workspace, workspace.active)?.[0] ?? workspace.active;
      const currentIndex = stops.indexOf(currentStop);

      if (isDigit) {
        const targetIndex = Number(event.code.slice(-1)) - 1;
        const target = stops[targetIndex];
        if (!target) return;
        event.preventDefault();
        if (target !== currentStop) pan(targetIndex > currentIndex ? 'down' : 'up');
        selectTab(target);
        return;
      }

      if (stops.length < 2) return;
      event.preventDefault();
      const delta = event.code === 'ArrowUp' ? -1 : 1;
      // Direction follows the key, not the index, so wrapping past either
      // end still pans the way the key points.
      pan(delta > 0 ? 'down' : 'up');
      selectTab(stops[(currentIndex + delta + stops.length) % stops.length]);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [contentRef]);
}
