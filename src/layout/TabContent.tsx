import { memo, useCallback } from 'react';
import { addNoteToPdf, performRename } from '../app/fileActions';
import { openRelativePath } from '../app/navigation';
import { setForceEditPath, useViewStore } from '../app/viewStore';
import { CanvasView } from '../canvas/CanvasView';
import { DocumentView } from '../document/DocumentView';
import { Editor } from '../editor/Editor';
import { HubView } from '../notes/HubView';
import { formatFolder } from '../notes/noteStats';
import { useNoteStats } from '../notes/useOpenNoteStats';
import { isPdfPath, notePathForPdf } from '../pdf/pdfFiles';
import { PdfView } from '../pdf/PdfView';
import { isDocPath } from '../vault/docTypes';
import { toRelativePath } from '../vault/syncEngine';
import { useVaultFiles } from '../vault/vaultFilesStore';

/** The view for one open tab — the whole content area alone, or one pane of a split. */
export const TabContent = memo(function TabContent({ path, vaultRoot }: { path: string; vaultRoot: string }) {
  const relativePath = toRelativePath(vaultRoot, path);
  const isPdf = isPdfPath(path);
  const pdf = useVaultFiles((state) => (isPdf ? state.pdfNotes.find((candidate) => candidate.path === relativePath) ?? null : null));
  const indexedNote = useVaultFiles((state) => state.allNotes?.find((candidate) => candidate.path === relativePath) ?? null);
  const hasFusedNote = useVaultFiles((state) => pdf !== null && state.allNotes?.some((candidate) => candidate.path === notePathForPdf(pdf.path)) === true);
  const isReadingMode = useViewStore((state) => state.isReadingMode);
  const isForcedEdit = useViewStore((state) => state.forceEditPath === path);
  const words = useNoteStats((state) => state.stats.get(path)?.words ?? null);
  const note = pdf ?? indexedNote;

  // Backs each view's title field. Tied to its note, so a view on its way out can't rename the tab that replaced it.
  const renameTitle = useCallback(
    async (newTitle: string) => {
      if (note) await performRename(note, newTitle);
    },
    [note],
  );

  if (isPdf) {
    return (
      <PdfView
        pdfPath={path}
        hasNote={hasFusedNote}
        vaultRoot={vaultRoot}
        onNavigate={openRelativePath}
        onRenameTitle={renameTitle}
        onAddNote={(content) => pdf && void addNoteToPdf(pdf, content)}
        readOnly={isReadingMode}
      />
    );
  }
  if (isDocPath(path)) {
    return <DocumentView key={path} path={path} vaultRoot={vaultRoot} isReadOnly={isReadingMode} />;
  }
  if (note?.isCanvas) {
    return <CanvasView key={path} path={path} vaultRoot={vaultRoot} isReadOnly={isReadingMode} onNavigate={openRelativePath} onRenameTitle={renameTitle} />;
  }
  if (note?.isHub && !isForcedEdit) {
    return <HubView key={path} note={note} vaultRoot={vaultRoot} onNavigate={openRelativePath} onEditSource={() => setForceEditPath(path)} />;
  }
  return (
    <div className="flex h-full flex-col">
      {note?.isHub && (
        <div className="flex shrink-0 items-center justify-end border-b border-b-border-subtle px-2 py-1">
          <button
            type="button"
            onClick={() => setForceEditPath(null)}
            className="text-fg-faint hover:text-fg-prominent"
            style={{ fontSize: 'var(--font-size-sm)' }}
          >
            [back to hub view]
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1">
        <Editor
          key={path}
          path={path}
          vaultRoot={vaultRoot}
          onNavigate={openRelativePath}
          onRenameTitle={renameTitle}
          readOnly={isReadingMode}
          meta={{ folder: formatFolder(relativePath), modified: note?.modified ?? null, words }}
        />
      </div>
    </div>
  );
});
