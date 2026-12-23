import { FrameCorners, House, MapTrifold, Selection } from '@phosphor-icons/react';
import { ToolButton } from '../editor/FormatToolbar';
import { ToolbarShell } from './ToolbarShell';


interface ViewToolbarProps {
  onResetView: () => void;
  onFitAll: () => void;
  onFitSelection: () => void;
  /** Nothing to frame on an empty board. */
  hasCards: boolean;
  hasSelection: boolean;
  isMinimapOpen: boolean;
  onToggleMinimap: () => void;
}

/** The "view" tool strip: camera shortcuts (plus the one that also recenters the cards). */
export function ViewToolbar({ onResetView, onFitAll, onFitSelection, hasCards, hasSelection, isMinimapOpen, onToggleMinimap }: ViewToolbarProps) {
  return (
    <ToolbarShell label="view">
      <ToolButton Icon={House} label="Reset view (center the cards)" onRun={onResetView} />
      <ToolButton Icon={FrameCorners} label="Zoom to fit all cards" onRun={onFitAll} isDisabled={!hasCards} />
      <ToolButton Icon={Selection} label="Zoom to selection" onRun={onFitSelection} isDisabled={!hasSelection} />
      <ToolButton
        Icon={MapTrifold}
        label={isMinimapOpen ? 'Hide minimap' : 'Show minimap'}
        onRun={onToggleMinimap}
        isActive={isMinimapOpen}
      />
    </ToolbarShell>
  );
}
