import { invoke } from '@tauri-apps/api/core';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { logUsageEvent } from '../db/usageEvents';
import type { NoteSummary } from '../db/queries/notes';
import { animateFolderDelete } from '../layout/folderDeleteAnimation';
import { openAbsolutePath, remapTabsUnderFolder, removeTabsEverywhere, renameTabId } from '../layout/workspaceStore';
import { createPdfNote, deletePdf, movePdfPair, renamePdfPair } from '../pdf/pdfEngine';
import { notePathForPdf } from '../pdf/pdfFiles';
import { CANVAS_EXTENSION } from '../vault/canvasTypes';
import { DOC_EXTENSION, newDocFileText } from '../vault/docTypes';
import { createFolder, deleteFolder, moveFolder, moveNoteToFolder, renameFolder } from '../vault/folderEngine';
import { renameNote } from '../vault/renameEngine';
import { syncFile, syncRemoved } from '../vault/syncEngine';
import { isInTrash, TRASH_FOLDER } from '../vault/trash';
import { refreshNotes, setFileError, setPendingDelete, useVaultFiles } from '../vault/vaultFilesStore';
import { useVaultStore } from '../vault/vaultStore';
import { setReadingMode } from './viewStore';

/** What the app does to the vault's files, for any menu, button or drag to call. Each one updates the file lists and
 *  the open tabs itself, and reports a failure in the right panel (`fileError`). */

/** The open vault. These actions are only reachable from UI that exists once there is one. */
function root(): string {
  const { vaultRoot } = useVaultStore.getState();
  if (!vaultRoot) throw new Error('No vault is open');
  return vaultRoot;
}

/** File-picker import: copies each chosen PDF into `folderPath` ('' = vault
 *  root) and opens the last one. Nothing is parsed or indexed. */
export async function importPdfs(folderPath: string): Promise<void> {
  const vaultRoot = root();
  try {
    const picked = await openDialog({ multiple: true, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!picked) return;
    const destDir = folderPath ? `${vaultRoot}/${folderPath}` : vaultRoot;
    let lastImported: string | null = null;
    for (const sourcePath of Array.isArray(picked) ? picked : [picked]) {
      lastImported = await invoke<string>('import_file', { destDir, sourcePath });
    }
    await refreshNotes();
    if (lastImported) openAbsolutePath(lastImported);
  } catch (error: unknown) {
    setFileError(error);
  }
}

/** "+ add note" on a note-less PDF — the split view appears once refreshed. */
export async function addNoteToPdf(pdf: NoteSummary, content?: string): Promise<void> {
  const vaultRoot = root();
  try {
    await createPdfNote(vaultRoot, pdf.path, content);
    await refreshNotes();
  } catch (error: unknown) {
    setFileError(error);
  }
}

/** `folderPath` targets a specific folder (e.g. from its context menu's
 *  "new note here") — omitted, it lands at the vault root like the
 *  sidebar's "+ new note" button. */
export async function createNote(folderPath?: string): Promise<void> {
  const vaultRoot = root();
  const title = `Untitled ${Date.now()}`;
  const relativePath = folderPath ? `${folderPath}/${title}.md` : `${title}.md`;
  const absolutePath = `${vaultRoot}/${relativePath}`;
  await invoke('write_note', { path: absolutePath, content: '' });
  await syncFile(vaultRoot, absolutePath);
  void logUsageEvent(vaultRoot, { type: 'create', path: relativePath, title }).catch((error: unknown) =>
    console.error('[usage] failed to log event', error),
  );
  await refreshNotes();
  openAbsolutePath(absolutePath);
  // A freshly created note is opened to be written into — reading mode
  // would make it immediately non-editable with no obvious way to start.
  setReadingMode(false);
}

/** Same shape as `createNote`, but writes a `.axcanvas` file seeded with an
 *  empty board — an ordinary filename collision (not a deterministic
 *  one-per-folder singleton like `createHub`) since a folder can hold many
 *  canvases. */
export async function createCanvas(folderPath?: string): Promise<void> {
  const vaultRoot = root();
  const title = `Untitled Canvas ${Date.now()}`;
  const relativePath = folderPath ? `${folderPath}/${title}${CANVAS_EXTENSION}` : `${title}${CANVAS_EXTENSION}`;
  const absolutePath = `${vaultRoot}/${relativePath}`;
  const content = JSON.stringify({ version: 1, cards: [], groups: [], arrows: [] });
  await invoke('write_note', { path: absolutePath, content });
  await syncFile(vaultRoot, absolutePath);
  void logUsageEvent(vaultRoot, { type: 'create', path: relativePath, title, detail: { kind: 'canvas' } }).catch(
    (error: unknown) => console.error('[usage] failed to log event', error),
  );
  await refreshNotes();
  openAbsolutePath(absolutePath);
}

/** Same shape as `createCanvas`, but writes an empty `.axdoc` paginated document. */
export async function createDocument(folderPath?: string): Promise<void> {
  const vaultRoot = root();
  const title = `Untitled Document ${Date.now()}`;
  const relativePath = folderPath ? `${folderPath}/${title}${DOC_EXTENSION}` : `${title}${DOC_EXTENSION}`;
  const absolutePath = `${vaultRoot}/${relativePath}`;
  await invoke('write_note', { path: absolutePath, content: newDocFileText() });
  await syncFile(vaultRoot, absolutePath);
  void logUsageEvent(vaultRoot, { type: 'create', path: relativePath, title, detail: { kind: 'document' } }).catch(
    (error: unknown) => console.error('[usage] failed to log event', error),
  );
  await refreshNotes();
  openAbsolutePath(absolutePath);
  setReadingMode(false);
}

/** Same shape as `createNote`, but pre-fills the fenced ```hub config block
 *  (see parseHubBlock.ts) scoped to `folderPath` — the note opens straight
 *  into HubView (TabContent.tsx keys off notes.is_hub, set
 *  by syncEngine.ts as soon as this first sync runs). */
/** A folder either has a hub or doesn't — the hub's own filename is
 *  deterministic ("<Folder> Hub.md" / "Vault Hub.md" at root) so this is
 *  naturally idempotent: calling it again for a folder that already has
 *  one just opens that hub instead of creating a duplicate. */
export async function createHub(folderPath?: string): Promise<void> {
  const vaultRoot = root();
  const folder = folderPath ?? '';
  const folderName = folder ? folder.split('/').pop() ?? folder : 'Vault';
  const title = `${folderName} Hub`;
  const relativePath = folder ? `${folder}/${title}.md` : `${title}.md`;
  const absolutePath = `${vaultRoot}/${relativePath}`;

  const existing = useVaultFiles.getState().allNotes?.find((note) => note.path === relativePath);
  if (existing) {
    if (existing.isHub) {
      openAbsolutePath(absolutePath);
    } else {
      // Vanishingly rare: a non-hub note already sits at the exact
      // deterministic hub filename — refuse rather than silently
      // overwriting whatever the user actually wrote there.
      setFileError(`"${title}" already exists here and isn't a hub`);
    }
    return;
  }

  const content = ['```hub', `folder: ${folder}`, 'recursive: true', 'sort: modified', 'groupBy: flat', '```', ''].join('\n');
  await invoke('write_note', { path: absolutePath, content });
  await syncFile(vaultRoot, absolutePath);
  void logUsageEvent(vaultRoot, { type: 'create', path: relativePath, title, detail: { kind: 'hub' } }).catch(
    (error: unknown) => console.error('[usage] failed to log event', error),
  );
  await refreshNotes();
  openAbsolutePath(absolutePath);
}

/** Reveals a note or folder's file in the OS file explorer (Finder). */
export async function revealNote(note: NoteSummary): Promise<void> {
  const vaultRoot = root();
  await revealItemInDir(`${vaultRoot}/${note.path}`);
}

export async function revealFolder(folderPath: string): Promise<void> {
  const vaultRoot = root();
  await revealItemInDir(`${vaultRoot}/${folderPath}`);
}

/** Permanently deletes a note's file. Closes its tab (a no-op if it isn't
 *  open) and marks it deleted in the index the same way syncEngine does
 *  when it notices a file vanish from disk on its own. Called only after
 *  `pendingDelete`'s confirmation card has been accepted. */
export async function deleteNoteForever(note: NoteSummary, keepNote = false): Promise<void> {
  const vaultRoot = root();
  const absolutePath = `${vaultRoot}/${note.path}`;
  try {
    if (note.isPdf) {
      await deletePdf(vaultRoot, note, keepNote);
      // A kept note stops being fused — the open PDF tab turns into its note's tab.
      if (keepNote) renameTabId(absolutePath, `${vaultRoot}/${notePathForPdf(note.path)}`);
      else removeTabsEverywhere((id) => id === absolutePath);
      await refreshNotes();
      return;
    }
    await invoke('delete_note', { path: absolutePath });
    await syncRemoved(vaultRoot, absolutePath);
    void logUsageEvent(vaultRoot, { type: 'delete', path: note.path, title: note.title }).catch(
      (error: unknown) => console.error('[usage] failed to log event', error),
    );
    removeTabsEverywhere((id) => id === absolutePath);
    await refreshNotes();
  } catch (error: unknown) {
    setFileError(error);
  }
}

/** Permanently deletes a folder and everything inside it, closing any open
 *  tabs that lived under it. Called only after `pendingDelete`'s
 *  confirmation card has been accepted. */
export async function deleteFolderForever(folderPath: string): Promise<void> {
  const vaultRoot = root();
  // The exit animation starts first, while the folder's rows and tab group
  // still exist; state only changes once both it and the delete are done.
  const exit = animateFolderDelete(folderPath);
  try {
    await Promise.all([deleteFolder(vaultRoot, folderPath), exit.finished]);
    removeTabsEverywhere((id) => id.startsWith(`${vaultRoot}/${folderPath}/`));
    await refreshNotes();
    exit.release();
  } catch (error: unknown) {
    exit.cancel();
    setFileError(error);
  }
}

/** Shared by the sidebar's inline rename and the editor's title field —
 *  both ultimately do the same rename against the same note. */
export async function performRename(note: NoteSummary, newTitle: string): Promise<void> {
  const vaultRoot = root();
  const title = newTitle.trim();
  if (!title || title === note.title) return;

  setFileError(null);
  try {
    if (note.isPdf) {
      const newPdfPath = await renamePdfPair(vaultRoot, note, title);
      renameTabId(`${vaultRoot}/${note.path}`, `${vaultRoot}/${newPdfPath}`);
      await refreshNotes();
      return;
    }
    const result = await renameNote(vaultRoot, note.id, title);
    if (result.failures.length > 0) {
      setFileError(`Renamed, but links in these files weren't updated: ${result.failures.map((f) => f.path).join(', ')}`);
    }
    // A rename can affect a tab even when it's not the active one (a note
    // renamed from elsewhere, e.g. the sidebar, while open in the
    // background) — so this remaps by tab id, not just the active path.
    renameTabId(`${vaultRoot}/${note.path}`, `${vaultRoot}/${result.newPath}`);
    await refreshNotes();
  } catch (error: unknown) {
    setFileError(error);
    throw error;
  }
}

/** Drag-drop: moves a note into a different folder. Title/id stay put, so
 *  (unlike a folder move) at most one open tab ever needs remapping. */
export async function moveNote(note: NoteSummary, targetFolderPath: string): Promise<void> {
  const vaultRoot = root();
  try {
    const newPath = note.isPdf
      ? await movePdfPair(vaultRoot, note, targetFolderPath)
      : await moveNoteToFolder(vaultRoot, note, targetFolderPath);
    if (newPath === note.path) return;
    renameTabId(`${vaultRoot}/${note.path}`, `${vaultRoot}/${newPath}`);
    await refreshNotes();
  } catch (error: unknown) {
    setFileError(error);
  }
}

/** Drag-drop: moves a folder (and everything inside it) into a different
 *  parent — every open tab under it needs remapping, not just one. */
export async function moveFolderInto(folderPath: string, targetParentPath: string): Promise<void> {
  const vaultRoot = root();
  try {
    const newPath = await moveFolder(vaultRoot, folderPath, targetParentPath);
    if (newPath === folderPath) return;
    remapTabsUnderFolder(`${vaultRoot}/${folderPath}`, `${vaultRoot}/${newPath}`);
    await refreshNotes();
  } catch (error: unknown) {
    setFileError(error);
  }
}

/** Delete = move into the bin (recoverable); only items already in the bin are removed for good. */
export async function trashNote(note: NoteSummary): Promise<void> {
  const vaultRoot = root();
  try {
    if (note.isPdf) await movePdfPair(vaultRoot, note, TRASH_FOLDER);
    else await moveNoteToFolder(vaultRoot, note, TRASH_FOLDER);
    removeTabsEverywhere((id) => id === `${vaultRoot}/${note.path}`);
    await refreshNotes();
  } catch (error: unknown) {
    setFileError(error);
  }
}

export async function trashFolder(folderPath: string): Promise<void> {
  const vaultRoot = root();
  try {
    await moveFolder(vaultRoot, folderPath, TRASH_FOLDER);
    removeTabsEverywhere((id) => id.startsWith(`${vaultRoot}/${folderPath}/`));
    await refreshNotes();
  } catch (error: unknown) {
    setFileError(error);
  }
}

export async function renameFolderTo(folderPath: string, newName: string): Promise<void> {
  const vaultRoot = root();
  try {
    const newPath = await renameFolder(vaultRoot, folderPath, newName);
    if (newPath === folderPath) return;
    remapTabsUnderFolder(`${vaultRoot}/${folderPath}`, `${vaultRoot}/${newPath}`);
    await refreshNotes();
  } catch (error: unknown) {
    setFileError(error);
  }
}

/** `relativePath` is the full path: a name typed at the root, or one the caller
 *  has made collision-free (`uniqueFolderName`). */
export async function createFolderAt(relativePath: string): Promise<void> {
  const vaultRoot = root();
  try {
    await createFolder(vaultRoot, relativePath);
    await refreshNotes();
  } catch (error: unknown) {
    setFileError(error);
  }
}

/** Renames the file behind an open tab. */
export function renameTabFile(tabId: string, newTitle: string): void {
  const vaultRoot = root();
  const note = useVaultFiles.getState().treeAllNotes.find((candidate) => `${vaultRoot}/${candidate.path}` === tabId);
  if (note) void performRename(note, newTitle).catch(() => {});
}

/** The delete button: into the bin, or for something already there, gone for good once confirmed. */
export function requestDeleteNote(note: NoteSummary): void {
  if (isInTrash(note.path)) setPendingDelete({ kind: 'note', note });
  else void trashNote(note);
}

export function requestDeleteFolder(folderPath: string): void {
  if (isInTrash(folderPath)) setPendingDelete({ kind: 'folder', path: folderPath });
  else void trashFolder(folderPath);
}

export function requestEmptyTrash(): void {
  setPendingDelete({ kind: 'folder', path: TRASH_FOLDER });
}
