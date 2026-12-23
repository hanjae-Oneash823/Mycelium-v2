import { useRef } from 'react';
import { FilePdf, FileText, Image, Note, Stack, TextAa, TextT, Warning } from '@phosphor-icons/react';
import { ToolButton, ToolDivider } from '../editor/FormatToolbar';
import type { Point } from './canvasGeometry';
import { STICKY_CARD_BG, WARNING_CARD_BG } from './canvasConstants';
import { ToolbarShell } from './ToolbarShell';

/** Each icon is tinted like the card it creates. */
const COLOR_TEXT = 'var(--fg-prominent)';
const COLOR_TITLE = 'var(--fg-prominent)';
const COLOR_NOTE = 'var(--accent-link)';
const COLOR_PDF = 'var(--accent-link-broken)';
const COLOR_IMAGE = 'var(--accent-tag)';

/** Space between the strip's buttons and the search popover opened under them. */
const PICKER_GAP_PX = 4;

interface NewToolbarProps {
  onAddText: () => void;
  onAddTitle: () => void;
  onAddSticky: () => void;
  onAddWarning: () => void;
  /** Open the note/PDF picker at a screen position. */
  onPickNote: (anchor: Point) => void;
  onPickPdf: (anchor: Point) => void;
  onPickCanvas: (anchor: Point) => void;
  onAddImage: () => void;
}

/** The "new" tool strip: one button per kind of card the board can hold.
 *  New cards land at the center of the current view. */
export function NewToolbar({ onAddText, onAddTitle, onAddSticky, onAddWarning, onPickNote, onPickPdf, onPickCanvas, onAddImage }: NewToolbarProps) {
  const pickersRef = useRef<HTMLSpanElement>(null);

  function pickerAnchor(): Point {
    const rect = pickersRef.current?.getBoundingClientRect();
    return { x: rect?.left ?? 0, y: (rect?.bottom ?? 0) + PICKER_GAP_PX };
  }

  return (
    <ToolbarShell label="new">
      <ToolButton Icon={TextAa} label="New text card" iconColor={COLOR_TEXT} onRun={onAddText} />
      <ToolButton Icon={TextT} label="New title" iconColor={COLOR_TITLE} onRun={onAddTitle} />
      <ToolButton Icon={Note} label="New sticky" iconColor={STICKY_CARD_BG} onRun={onAddSticky} />
      <ToolButton Icon={Warning} label="New warning" iconColor={WARNING_CARD_BG} onRun={onAddWarning} />
      <ToolDivider />
      <span ref={pickersRef} className="flex items-center gap-0.5">
        <ToolButton Icon={FileText} label="Add note…" iconColor={COLOR_NOTE} onRun={() => onPickNote(pickerAnchor())} />
        <ToolButton Icon={FilePdf} label="Add PDF…" iconColor={COLOR_PDF} onRun={() => onPickPdf(pickerAnchor())} />
        <ToolButton Icon={Stack} label="Add canvas…" iconColor={COLOR_NOTE} onRun={() => onPickCanvas(pickerAnchor())} />
      </span>
      <ToolButton Icon={Image} label="Add image…" iconColor={COLOR_IMAGE} onRun={onAddImage} />
    </ToolbarShell>
  );
}
