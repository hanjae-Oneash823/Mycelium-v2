import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import { getDb } from '../db/client';
import { listNotes, type NoteSummary } from '../db/queries/notes';
import { isLabPath } from '../lab/labFormat';
import { listPdfSummaries } from '../pdf/pdfEngine';
import { mergePdfNotes } from '../pdf/pdfFiles';
import { keepListing, shareNotes, sharePaths } from './noteLists';
import { toRelativePath } from './syncEngine';
import { TRASH_FOLDER } from './trash';
import { useVaultStore } from './vaultStore';

export type PendingDelete = { kind: 'note'; note: NoteSummary } | { kind: 'folder'; path: string };

interface FileLists {
  /** Every indexed note, whatever the tag filter; null until first loaded. */
  allNotes: NoteSummary[] | null;
  /** The indexed notes carrying `selectedTag` (all of them without one). */
  notes: NoteSummary[] | null;
  /** PDFs are listed from disk, not the index (see pdf/pdfFiles.ts). */
  pdfNotes: NoteSummary[];
  selectedTag: string | null;
}

interface VaultFilesState extends FileLists {
  /** Every folder on disk, empty ones included. */
  folderPaths: string[];
  /** What the file panel lists: `notes` with PDFs merged in. Edit times in this and the next can be out of date. */
  treeNotes: NoteSummary[];
  /** The same for every note, ignoring the tag filter. */
  treeAllNotes: NoteSummary[];
  /** The last file operation's error, shown at the foot of the right panel. */
  fileError: string | null;
  /** A permanent delete waiting for its confirmation. */
  pendingDelete: PendingDelete | null;
}

export const useVaultFiles = create<VaultFilesState>(() => ({
  allNotes: null,
  notes: null,
  pdfNotes: [],
  selectedTag: null,
  folderPaths: [],
  treeNotes: [],
  treeAllNotes: [],
  fileError: null,
  pendingDelete: null,
}));

/** Sets the source lists and re-derives the merged ones, which keep their identity while they list the same files:
 *  the file panel animates whenever its list changes. */
function setLists(change: Partial<FileLists>): void {
  useVaultFiles.setState((state) => {
    const { allNotes, notes, pdfNotes, selectedTag } = { ...state, ...change };
    return {
      ...change,
      treeNotes: keepListing(state.treeNotes, mergePdfNotes(notes ?? [], pdfNotes, selectedTag !== null)),
      treeAllNotes: keepListing(state.treeAllNotes, mergePdfNotes(allNotes ?? [], pdfNotes, false)),
    };
  });
}

export function setSelectedTag(selectedTag: string | null): void {
  setLists({ selectedTag });
}

export function setFileError(error: unknown): void {
  useVaultFiles.setState({ fileError: error === null ? null : error instanceof Error ? error.message : String(error) });
}

export function setPendingDelete(pendingDelete: PendingDelete | null): void {
  useVaultFiles.setState({ pendingDelete });
}

async function fetchNotes(vaultRoot: string, tag: string | null): Promise<NoteSummary[]> {
  const db = await getDb(vaultRoot);
  return listNotes(db, tag ? { tag } : {});
}

/** Every folder on disk, vault-relative — includes empty ones, unlike
 *  deriving folders from note paths alone (see folderTree.ts). */
async function fetchFolders(vaultRoot: string): Promise<string[]> {
  const absolutePaths = await invoke<string[]>('list_vault_folders', { root: vaultRoot });
  return absolutePaths.map((path) => toRelativePath(vaultRoot, path)).filter((path) => !isLabPath(path));
}

/** Re-reads the vault's file lists. `isContentOnly`: only note bodies changed, so the folder and PDF lists (both disk
 *  walks) can't have changed. */
export async function refreshNotes(isContentOnly = false): Promise<void> {
  const { vaultRoot } = useVaultStore.getState();
  if (!vaultRoot) return;
  const { selectedTag } = useVaultFiles.getState();
  const [all, tagged, folders, pdfs] = await Promise.all([
    fetchNotes(vaultRoot, null),
    selectedTag ? fetchNotes(vaultRoot, selectedTag) : null,
    isContentOnly ? null : fetchFolders(vaultRoot),
    isContentOnly ? null : listPdfSummaries(vaultRoot),
  ]);
  const state = useVaultFiles.getState();
  const allNotes = shareNotes(state.allNotes ?? [], all);
  // The filter changed meanwhile: that change's own refresh brings the matching notes.
  const isTagCurrent = state.selectedTag === selectedTag;
  setLists({
    allNotes,
    ...(isTagCurrent && { notes: tagged ? shareNotes(state.notes ?? [], tagged) : allNotes }),
    ...(pdfs && { pdfNotes: shareNotes(state.pdfNotes, pdfs) }),
  });
  if (!folders) return;
  // The bin always exists, so it shows in the tree/browser even when empty.
  const hasTrash = folders.includes(TRASH_FOLDER);
  useVaultFiles.setState({ folderPaths: sharePaths(state.folderPaths, hasTrash ? folders : [...folders, TRASH_FOLDER]) });
  if (!hasTrash) await invoke('ensure_dir', { path: `${vaultRoot}/${TRASH_FOLDER}` });
}
