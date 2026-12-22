import Database from '@tauri-apps/plugin-sql';
import { invoke } from '@tauri-apps/api/core';
import { getHealthDb } from '../db/healthClient';
import { getPlannerDb } from '../db/plannerClient';
import { getUsageDb } from '../db/usageClient';
import { reloadWindow, settleAutosave } from '../vault/reloadWindow';

/** These types mirror src-tauri/src/commands/data_backup.rs. */
export type StoreId = 'planner' | 'health' | 'usage' | 'sticky';

export interface DataStore {
  id: StoreId;
  count: number;
  /** Null for the live sticky notes: they share a file with the search index. */
  size: number | null;
}

export interface DataBackup {
  id: string;
  created_ms: number;
  kind: 'daily' | 'manual' | 'before-restore';
  stores: DataStore[];
}

export interface DataOverview {
  stores: DataStore[];
  index_size: number;
  /** Newest first. */
  backups: DataBackup[];
  folder: string;
}

export const readDataOverview = (root: string) => invoke<DataOverview>('data_overview', { root });
export const backUpNow = (root: string) => invoke<void>('data_backup_now', { root });

const CHECK_EVERY_MS = 60 * 60 * 1000;
let dailyTimer: number | undefined;

/** Backs up now if the last one is a day old, then keeps checking while the app stays open. Never throws:
 *  a failed backup must not keep the vault from opening, and the Data settings show that it's overdue. */
export async function startDailyBackups(root: string): Promise<void> {
  const backUp = () =>
    invoke<void>('data_backup_if_due', { root }).catch((error: unknown) => console.error('[backup] daily backup failed:', error));
  window.clearInterval(dailyTimer);
  dailyTimer = window.setInterval(() => void backUp(), CHECK_EVERY_MS);
  await backUp();
}

/** Puts a backup back and reloads the window. The app's connections are closed first, since the files are
 *  replaced; if the restore fails they reopen and the app carries on with its data unchanged. */
export async function restoreBackup(root: string, id: string): Promise<void> {
  await settleAutosave();
  const databases = await Promise.all([getPlannerDb(root), getHealthDb(root), getUsageDb(root)]);
  try {
    // By name: without one, the plugin closes every database.
    await Promise.all(databases.map((db) => db.close(db.path)));
    await invoke('data_restore', { root, id });
  } catch (error: unknown) {
    await Promise.all(databases.map((db) => Database.load(db.path)));
    throw error;
  }
  await reloadWindow();
}
