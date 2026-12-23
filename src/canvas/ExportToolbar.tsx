import { DownloadSimple } from '@phosphor-icons/react';
import { ToolButton } from '../editor/FormatToolbar';
import { ToolbarShell } from './ToolbarShell';

interface ExportToolbarProps {
  /** Nothing to export from an empty board, or while an export is running. */
  isDisabled: boolean;
  onExportImage: () => void;
}

/** The "export" tool strip. */
export function ExportToolbar({ isDisabled, onExportImage }: ExportToolbarProps) {
  return (
    <ToolbarShell label="export">
      <ToolButton Icon={DownloadSimple} label="Export as image (PNG)" onRun={onExportImage} isDisabled={isDisabled} />
    </ToolbarShell>
  );
}
