import { invoke } from '@tauri-apps/api/core';

/** Longer than the note and tab autosave delays (Editor.tsx, useTabSession.ts), so a last edit is on disk first. */
export const AUTOSAVE_SETTLE_MS = 700;

export const settleAutosave = () => new Promise<void>((resolve) => window.setTimeout(resolve, AUTOSAVE_SETTLE_MS));

/** Starts the window over: every store, editor and queue reads its data again, as at launch. */
export async function reloadWindow(): Promise<void> {
  await invoke('stop_all_sessions');
  window.location.reload();
}
