import { startDailyBackups } from '../backup/dataBackups';
import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { reconcileVault } from './reconcile';
import { syncFile, syncRemoved, takeStructureChange } from './syncEngine';
import { backfillRagIndex, queueRagIndexWhenQuiet, queueRagRemove } from '../rag/ragIndex';
import { forgetNoteSession } from '../editor/noteSessions';
import { getAppConfig, patchAppConfig } from '../app/appConfig';
import { externalRenames, type Rename, type VaultChangeEvent } from './externalRenames';

type VaultStatus = 'idle' | 'loading' | 'ready' | 'error';

interface VaultState {
  vaultRoot: string | null;
  status: VaultStatus;
  error: string | null;
  /** Bumped after every watcher-driven DB sync (file created/modified/removed
   *  on disk, the app's own saves included). Query-driven panels subscribe to
   *  this or one of the two below to know when to refetch — otherwise a file
   *  change updates the DB but the UI never learns about it until something
   *  else happens to re-render. */
  syncVersion: number;
  /** Bumped only when the sync changed which notes exist, or their titles, tags or links — not on a plain text
   *  edit. For panels that show nothing else (tags, backlinks, unresolved links, graph). */
  structureVersion: number;
  /** Like structureVersion, plus now and then during plain edits so "edited 5m ago" stays right. For the note list. */
  noteListVersion: number;
  /** Absolute paths in the batch behind the latest syncVersion bump. */
  lastChangedPaths: ReadonlySet<string>;
  /** True when that batch only edited existing notes, so no file or folder was added, removed or renamed. */
  wasContentOnlyChange: boolean;
  openVault: (path: string) => Promise<void>;
  initFromConfig: () => Promise<void>;
}

/** How old a listed note's edit time may get while it is being edited. The labels count in minutes (formatRelativeTime). */
const EDIT_TIME_REFRESH_MS = 60_000;
/** Path → when a change to it last refreshed the note list. */
const listedAt = new Map<string, number>();

let unlistenChange: UnlistenFn | null = null;

const renameListeners = new Set<(rename: Rename) => void>();

/** Called for each file renamed outside the app, after the index has caught up. Returns the unsubscribe. */
export function onExternalRename(listener: (rename: Rename) => void): () => void {
  renameListeners.add(listener);
  return () => renameListeners.delete(listener);
}

/**
 * Processes one debounced batch of external file-change events. Every
 * `removed` event is awaited to completion (tombstoning its row) before any
 * `created`/`modified` event runs — a same-batch external rename (old path
 * removed, new path created) needs the old row already tombstoned by the
 * time noteIdFor's content-hash matching (noteIndex.ts) runs on the new
 * path, or it looks like an unrelated delete-and-create instead of a rename.
 */
async function processChangeBatch(vaultRoot: string, events: VaultChangeEvent[]): Promise<void> {
  const removed = events.filter((event) => event.kind === 'removed');
  const rest = events.filter((event) => event.kind !== 'removed');

  await Promise.all(removed.map((event) => syncRemoved(vaultRoot, event.path)));
  await Promise.all(rest.map((event) => syncFile(vaultRoot, event.path)));

  removed.forEach((event) => forgetNoteSession(event.path));

  // The RAG index updates in the background, one file at a time (rag/ragIndex.ts).
  removed.forEach((event) => queueRagRemove(vaultRoot, event.path));
  rest.forEach((event) => queueRagIndexWhenQuiet(vaultRoot, event.path, Date.now()));
}

export const useVaultStore = create<VaultState>((set, get) => ({
  vaultRoot: null,
  status: 'idle',
  error: null,
  syncVersion: 0,
  structureVersion: 0,
  noteListVersion: 0,
  lastChangedPaths: new Set<string>(),
  wasContentOnlyChange: false,

  initFromConfig: async () => {
    const config = await getAppConfig();
    if (config.last_vault_path) {
      await get().openVault(config.last_vault_path);
    }
  },

  openVault: async (path: string) => {
    set({ status: 'loading', error: null });
    try {
      await invoke('watch_vault', { path });
      // Grants the asset protocol runtime read access to this vault's
      // directory tree — imageWidget.ts uses `convertFileSrc` to stream
      // image files straight to the webview, which needs this scope
      // widened per-vault since the path is chosen at runtime, not known
      // at build time (see allow_vault_asset_access's own doc comment).
      await invoke('allow_vault_asset_access', { path });
      // Before anything opens the databases, so the day's backup predates any schema change an update brings.
      await startDailyBackups(path);
      await reconcileVault(path);
      // Not awaited: the first run downloads the embedding model and embeds the whole vault.
      void backfillRagIndex(path).catch((error: unknown) => console.error('[rag] backfill failed:', error));

      if (unlistenChange) {
        unlistenChange();
        unlistenChange = null;
      }
      unlistenChange = await listen<VaultChangeEvent[]>('vault://changed', (event) => {
        void processChangeBatch(path, event.payload).then(() => {
          const isContentOnly = event.payload.every((change) => change.kind === 'modified' && !change.path.endsWith('.pdf'));
          const isStructural = takeStructureChange() || !isContentOnly;
          const now = Date.now();
          const isListStale = isStructural || event.payload.some((change) => now - (listedAt.get(change.path) ?? 0) >= EDIT_TIME_REFRESH_MS);
          if (isListStale) event.payload.forEach((change) => listedAt.set(change.path, now));
          set((state) => ({
            syncVersion: state.syncVersion + 1,
            structureVersion: state.structureVersion + (isStructural ? 1 : 0),
            noteListVersion: state.noteListVersion + (isListStale ? 1 : 0),
            wasContentOnlyChange: isContentOnly,
            lastChangedPaths: new Set(event.payload.flatMap((change) => (change.from ? [change.path, change.from] : [change.path]))),
          }));
          externalRenames(event.payload).forEach((rename) => renameListeners.forEach((listener) => listener(rename)));
        });
      });

      const config = await getAppConfig();
      const recentVaults = Array.from(new Set([path, ...config.recent_vaults])).slice(0, 10);
      await patchAppConfig({ last_vault_path: path, recent_vaults: recentVaults });

      set({ vaultRoot: path, status: 'ready' });
    } catch (error: unknown) {
      set({ status: 'error', error: error instanceof Error ? error.message : String(error) });
    }
  },
}));
