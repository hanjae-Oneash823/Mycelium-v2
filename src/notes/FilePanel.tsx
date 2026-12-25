import { memo, useRef, useState } from 'react';
import { FileDoc, FilePdf, FilePlus, FolderOpen, FolderPlus, Stack, Tree } from '@phosphor-icons/react';
import {
  createCanvas, createDocument, createFolderAt, createHub, createNote, importPdfs, moveFolderInto, moveNote, performRename, renameFolderTo,
  requestDeleteFolder, requestDeleteNote, requestEmptyTrash, revealFolder, revealNote,
} from '../app/fileActions';
import { openRelativePath } from '../app/navigation';
import type { NoteSummary } from '../db/queries/notes';
import { ICON_SIZE } from '../design/icons';
import { usePanelLayoutStore } from '../layout/panelLayoutStore';
import { PacketIconButton, SidebarPacket } from '../layout/SidebarPacket';
import { useActiveRelativePath } from '../layout/workspaceStore';
import { setFileError, useVaultFiles } from '../vault/vaultFilesStore';
import { FileBrowser } from './FileBrowser';
import { FolderTree, type FolderTreeProps } from './FolderTree';

/** The handlers the tree and the browser share; both edit the same vault. */
const FILE_HANDLERS = {
  onSelect: openRelativePath,
  onMoveNote: (note, targetFolderPath) => void moveNote(note, targetFolderPath),
  onMoveFolder: (folderPath, targetParentPath) => void moveFolderInto(folderPath, targetParentPath),
  onRenameFolder: (folderPath, newName) => void renameFolderTo(folderPath, newName),
  onDeleteNote: requestDeleteNote,
  onDeleteFolder: requestDeleteFolder,
  onRestoreNote: (note) => void moveNote(note, ''),
  onRestoreFolder: (folderPath) => void moveFolderInto(folderPath, ''),
  onEmptyTrash: requestEmptyTrash,
  onRevealNote: (note) => void revealNote(note),
  onRevealFolder: (folderPath) => void revealFolder(folderPath),
  onNewNoteInFolder: (folderPath) => void createNote(folderPath),
  onNewHubInFolder: (folderPath) => void createHub(folderPath),
  onNewCanvasInFolder: (folderPath) => void createCanvas(folderPath),
  onImportPdfInFolder: (folderPath) => void importPdfs(folderPath),
  onNewFolderInFolder: (path) => void createFolderAt(path),
} satisfies Partial<FolderTreeProps>;

/** The toolbar's "new folder" name box. */
function NewFolderInput({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  function commit() {
    onClose();
    if (name.trim()) void createFolderAt(name.trim());
  }
  return (
    <input
      autoFocus
      value={name}
      onChange={(event) => setName(event.target.value)}
      onBlur={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') onClose();
      }}
      placeholder="folder name"
      className="mb-1 w-full rounded-row border border-border bg-transparent px-2 py-1 text-left text-fg-prominent outline-none focus:border-border-strong"
      style={{ fontSize: 'var(--font-size-sm)' }}
    />
  );
}

/** The right panel's Files layer: the vault as a folder tree or a one-folder-at-a-time browser. */
export const FilePanel = memo(function FilePanel({ vaultRoot }: { vaultRoot: string }) {
  const filesView = usePanelLayoutStore((state) => state.filesView);
  const setFilesView = usePanelLayoutStore((state) => state.setFilesView);
  const notes = useVaultFiles((state) => state.treeNotes);
  const folderPaths = useVaultFiles((state) => state.folderPaths);
  const activePath = useActiveRelativePath(vaultRoot);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  // The name being typed. A ref, so a letter changes only its input; kept here because the tree unmounts rows that scroll away.
  const renameDraft = useRef('');
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);

  function startRename(note: NoteSummary) {
    renameDraft.current = note.title;
    setRenamingId(note.id);
    setFileError(null);
  }

  function commitRename(note: NoteSummary) {
    setRenamingId(null);
    void performRename(note, renameDraft.current).catch(() => {});
  }

  const treeProps: FolderTreeProps = {
    ...FILE_HANDLERS,
    vaultRoot,
    notes,
    folderPaths,
    activePath,
    renamingNoteId: renamingId,
    renameDraft,
    onStartRename: startRename,
    onRenameCommit: commitRename,
    onRenameCancel: () => setRenamingId(null),
    onNewFolderAtRoot: () => setIsCreatingFolder(true),
  };

  return (
    <SidebarPacket
      title={filesView === 'tree' ? 'Vault' : 'Browser'}
      isFill
      actions={
        <>
          {filesView === 'tree' && (
            <>
              <PacketIconButton title="new note" onClick={() => void createNote()}>
                <FilePlus size={ICON_SIZE.md} />
              </PacketIconButton>
              <PacketIconButton title="new canvas" onClick={() => void createCanvas()}>
                <Stack size={ICON_SIZE.md} />
              </PacketIconButton>
              <PacketIconButton title="new document" onClick={() => void createDocument()}>
                <FileDoc size={ICON_SIZE.md} />
              </PacketIconButton>
              <PacketIconButton title="import pdf" onClick={() => void importPdfs('')}>
                <FilePdf size={ICON_SIZE.md} />
              </PacketIconButton>
              <PacketIconButton title="new folder" onClick={() => setIsCreatingFolder(true)}>
                <FolderPlus size={ICON_SIZE.md} />
              </PacketIconButton>
              <span className="mx-1 h-3.5 w-px bg-border-subtle" />
            </>
          )}
          <PacketIconButton title="folder tree" color={filesView === 'tree' ? 'var(--fg-prominent)' : undefined} onClick={() => setFilesView('tree')}>
            <Tree size={ICON_SIZE.md} />
          </PacketIconButton>
          <PacketIconButton title="file browser" color={filesView === 'browser' ? 'var(--fg-prominent)' : undefined} onClick={() => setFilesView('browser')}>
            <FolderOpen size={ICON_SIZE.md} />
          </PacketIconButton>
        </>
      }
    >
      {filesView === 'tree' && isCreatingFolder && <NewFolderInput onClose={() => setIsCreatingFolder(false)} />}
      {filesView === 'tree' ? <FolderTree {...treeProps} /> : <FileBrowser {...treeProps} />}
    </SidebarPacket>
  );
});
