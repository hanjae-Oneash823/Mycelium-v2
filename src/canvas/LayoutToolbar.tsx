import { useRef } from 'react';
import { ArrowClockwise, ArrowCounterClockwise, FlipHorizontal, FlipVertical, MagicWand, TreeStructure } from '@phosphor-icons/react';
import { ToolButton, ToolDivider } from '../editor/FormatToolbar';
import { OPTIMIZE_PASSES, ROTATE_STEP_DEGREES } from './canvasConstants';
import { ToolbarShell } from './ToolbarShell';

const MENU_GAP_PX = 4;
const COLOR_OPTIMIZE = '#b18cf5';

interface LayoutToolbarProps {
  /** True when the tools act on the selected cards rather than the whole board. */
  isSelectionScoped: boolean;
  /** Which optimize pass is running, or null when idle. Locks every tool. */
  optimizePass: number | null;
  onOptimize: () => void;
  /** Opens the arrangement menu; `anchor` is just below the button, in screen px. */
  onArrange: (anchor: { x: number; y: number }) => void;
  onFlip: (axis: 'horizontal' | 'vertical') => void;
  /** `1` turns clockwise, `-1` counterclockwise. */
  onRotate: (direction: 1 | -1) => void;
}

/** The "layout" tool strip: whole-board arrangement tools, acting on the
 *  selection when several cards are selected. */
export function LayoutToolbar({ isSelectionScoped, optimizePass, onOptimize, onArrange, onFlip, onRotate }: LayoutToolbarProps) {
  const arrangeRef = useRef<HTMLSpanElement>(null);
  const isBusy = optimizePass !== null;
  const scope = isSelectionScoped ? 'selected cards' : 'whole board';
  return (
    <ToolbarShell label="layout">
      <ToolButton Icon={MagicWand} label={`Optimize layout (${scope})`} onRun={onOptimize} isDisabled={isBusy} iconColor={COLOR_OPTIMIZE} />
      <span ref={arrangeRef} className="flex">
        <ToolButton
          Icon={TreeStructure}
          label={`Arrange as a tree or radial layout (${scope})`}
          onRun={() => {
            const rect = arrangeRef.current?.getBoundingClientRect();
            if (rect) onArrange({ x: rect.left, y: rect.bottom + MENU_GAP_PX });
          }}
          isDisabled={isBusy}
          iconColor={COLOR_OPTIMIZE}
        />
      </span>
      <ToolDivider />
      <ToolButton Icon={FlipHorizontal} label={`Flip horizontally (${scope})`} onRun={() => onFlip('horizontal')} isDisabled={isBusy} />
      <ToolButton Icon={FlipVertical} label={`Flip vertically (${scope})`} onRun={() => onFlip('vertical')} isDisabled={isBusy} />
      <ToolButton Icon={ArrowCounterClockwise} label={`Rotate ${ROTATE_STEP_DEGREES}° counterclockwise (${scope})`} onRun={() => onRotate(-1)} isDisabled={isBusy} />
      <ToolButton Icon={ArrowClockwise} label={`Rotate ${ROTATE_STEP_DEGREES}° clockwise (${scope})`} onRun={() => onRotate(1)} isDisabled={isBusy} />
      {isBusy && (
        <span className="ml-1 text-fg-faint" style={{ fontSize: 'var(--font-size-sm)' }}>
          {optimizePass}/{OPTIMIZE_PASSES}
        </span>
      )}
    </ToolbarShell>
  );
}
