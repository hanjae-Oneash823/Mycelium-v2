import { ArrowUUpLeft, ArrowUUpRight } from '@phosphor-icons/react';
import { ToolButton } from '../editor/FormatToolbar';
import { ToolbarShell } from './ToolbarShell';


interface EditToolbarProps {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

/** The "edit" tool strip. Undo/redo also answer ⌘Z / ⇧⌘Z; the buttons
 *  are the always-working path (the native Edit menu can swallow those keys). */
export function EditToolbar({ canUndo, canRedo, onUndo, onRedo }: EditToolbarProps) {
  return (
    <ToolbarShell label="edit">
      <ToolButton Icon={ArrowUUpLeft} label="Undo (⌘Z)" onRun={onUndo} isDisabled={!canUndo} />
      <ToolButton Icon={ArrowUUpRight} label="Redo (⇧⌘Z)" onRun={onRedo} isDisabled={!canRedo} />
    </ToolbarShell>
  );
}
