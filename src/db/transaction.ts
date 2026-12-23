import { invoke } from '@tauri-apps/api/core';
import type Database from '@tauri-apps/plugin-sql';

/** SQL text and its `?` values. */
export type SqlStatement = readonly [sql: string, values: readonly (string | number | null)[]];

/** Runs all statements in one call and one transaction: all of them take effect, or none (src-tauri/src/commands/db_transaction.rs). */
export async function runTransaction(db: Database, statements: readonly SqlStatement[]): Promise<void> {
  await invoke('db_transaction', { db: db.path, statements });
}
