import { deleteFolderForever, deleteNoteForever } from '../app/fileActions';
import { notePathForPdf } from '../pdf/pdfFiles';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { isTrashFolder } from '../vault/trash';
import { setPendingDelete, useVaultFiles, type PendingDelete } from '../vault/vaultFilesStore';

const close = () => setPendingDelete(null);

function messageFor(pending: PendingDelete, hasFusedNote: boolean): string {
  if (pending.kind === 'note') {
    return hasFusedNote
      ? `Delete the PDF "${pending.note.title}"? Keep its note as a standalone note?`
      : `Delete "${pending.note.title}" forever? This can't be undone.`;
  }
  return isTrashFolder(pending.path)
    ? 'Empty the Trash? Everything in it is deleted forever.'
    : `Delete "${pending.path.split('/').pop()}" and everything inside it? This can't be undone.`;
}

/** Asks before a permanent delete (`pendingDelete`), wherever it was requested from. */
export function DeleteConfirm() {
  const pending = useVaultFiles((state) => state.pendingDelete);
  const fusedNotePath = pending?.kind === 'note' && pending.note.isPdf ? notePathForPdf(pending.note.path) : null;
  const hasFusedNote = useVaultFiles((state) => fusedNotePath !== null && state.allNotes?.some((note) => note.path === fusedNotePath) === true);
  if (!pending) return null;

  return (
    <ConfirmDialog
      message={messageFor(pending, hasFusedNote)}
      confirmLabel={hasFusedNote ? 'delete both' : pending.kind === 'folder' && isTrashFolder(pending.path) ? 'empty trash' : 'delete forever'}
      alternate={
        pending.kind === 'note' && hasFusedNote
          ? {
              label: 'keep note',
              onSelect: () => {
                void deleteNoteForever(pending.note, true);
                close();
              },
            }
          : undefined
      }
      onCancel={close}
      onConfirm={() => {
        if (pending.kind === 'note') void deleteNoteForever(pending.note);
        else void deleteFolderForever(pending.path);
        close();
      }}
    />
  );
}
