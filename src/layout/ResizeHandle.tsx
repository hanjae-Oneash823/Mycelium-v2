import { useState, type MouseEvent as ReactMouseEvent } from 'react';
import { startLiveWidthDrag, type PanelWidthVar } from './liveResize';

const DEFAULT_MIN_WIDTH_PX = 200;
const DEFAULT_MAX_WIDTH_PX = 480;

interface ResizeHandleProps {
  /** Which panel edge this sits on — determines drag-direction sign: a
   *  left-side panel grows as the pointer moves right, a right-side panel
   *  grows as it moves left. */
  side: 'left' | 'right';
  cssVar: PanelWidthVar;
  minPx?: number;
  maxPx?: number;
  onResizeEnd: (widthPx: number) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

const BORDER_WIDTH_PX = 0; // Sidebar.tsx has no border; the tone step is the divider
const HANDLE_WIDTH_PX = 6; // Tailwind's w-1.5
// The handle is an absolutely-positioned child of the bordered <aside> — its
// containing block is that element's *padding* box, which sits entirely
// inside the border (border is outside padding, per the CSS box model), not
// flush with the border's visible outer edge. So `right: 0` alone lands at
// the border's inner edge, not its center. This offset pushes the handle
// outward by half its own width plus half the border's width, landing it
// exactly centered on the visible border line.
const CENTER_OFFSET_PX = (HANDLE_WIDTH_PX + BORDER_WIDTH_PX) / 2;

/** Invisible drag strip straddling a panel's existing border, resizing it
 *  by writing the width straight to the elements bound to it (liveResize.ts),
 *  with no React state/re-render per frame — mirrors FolderTree.tsx's
 *  `beginDrag` (window-level mousemove/mouseup, removed on release). The
 *  shared CSS var and the persisted config are only written on release. */
export function ResizeHandle({ side, cssVar, minPx = DEFAULT_MIN_WIDTH_PX, maxPx = DEFAULT_MAX_WIDTH_PX, onResizeEnd }: ResizeHandleProps) {
  const [isDragging, setIsDragging] = useState(false);
  function handleMouseDown(event: ReactMouseEvent) {
    if (event.button !== 0) return;
    event.preventDefault();

    const startX = event.clientX;
    // Measured, not parsed from the CSS var: its default is in rem.
    const startWidth = event.currentTarget.parentElement?.getBoundingClientRect().width ?? minPx;
    let width = startWidth;
    const drag = startLiveWidthDrag(cssVar);
    setIsDragging(true);

    function handleMouseMove(moveEvent: MouseEvent) {
      const delta = moveEvent.clientX - startX;
      width = clamp(startWidth + (side === 'left' ? delta : -delta), minPx, maxPx);
      drag.set(width);
    }

    function handleMouseUp() {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      setIsDragging(false);
      drag.end(width);
      onResizeEnd(width);
    }

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  }

  return (
    <div
      onMouseDown={handleMouseDown}
      style={{ [side === 'left' ? 'right' : 'left']: `-${CENTER_OFFSET_PX}px` }}
      className="group absolute inset-y-0 z-10 flex w-1.5 cursor-col-resize justify-center"
    >
      <div className={`h-full w-px bg-accent-link ${isDragging ? 'opacity-100' : 'opacity-0'} transition-opacity duration-panel ease-panel group-hover:opacity-100`} />
    </div>
  );
}
