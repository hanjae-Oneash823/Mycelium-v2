import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import { useVaultStore } from '../vault/vaultStore';
import { computeNoteStats, type NoteStats } from './noteStats';

/** Wait for edits to settle (watcher syncs arrive in bursts) before re-reading. */
const STATS_REFRESH_DEBOUNCE_MS = 400;

/** Stats per open note, by absolute path. A store, so a save re-renders only what shows that note's numbers. */
export const useNoteStats = create<{ stats: ReadonlyMap<string, NoteStats> }>(() => ({ stats: new Map() }));

/**
 * Keeps `useNoteStats` filled for the given absolute note paths, computed from each
 * file's text (note bodies aren't in the index — see 0001_init.sql). A file is
 * read when it joins the list and again after each saved change to it. A file
 * that can't be read is logged and left out.
 */
export function useOpenNoteStats(paths: string[]): void {
  const syncVersion = useVaultStore((state) => state.syncVersion);
  const pathsKey = paths.join('\n');
  const latest = useRef(paths);
  latest.current = paths;

  // Collected here rather than read below: the store keeps only the latest batch, and the wait can span several.
  const changedRef = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => useVaultStore.subscribe((state, previous) => {
    if (state.syncVersion !== previous.syncVersion) changedRef.current = new Set([...changedRef.current, ...state.lastChangedPaths]);
  }), []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const due = latest.current.filter((path) => changedRef.current.has(path) || !useNoteStats.getState().stats.has(path));
      if (due.length === 0) return;
      // Changes to files that aren't open stay noted, for when they are opened again.
      changedRef.current = new Set([...changedRef.current].filter((path) => !due.includes(path)));
      void Promise.all(
        due.map(async (path): Promise<[string, NoteStats] | null> => {
          try {
            const raw = await invoke<string>('read_note', { path });
            return [path, computeNoteStats(raw)];
          } catch (error: unknown) {
            console.error(`Failed to read note for tab stats: ${path}`, error);
            return null;
          }
        }),
      ).then((entries) => {
        const counted = entries.filter((entry): entry is [string, NoteStats] => entry !== null);
        useNoteStats.setState(({ stats }) => ({ stats: new Map([...stats, ...counted].filter(([path]) => latest.current.includes(path))) }));
      });
    }, STATS_REFRESH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [pathsKey, syncVersion]);
}
