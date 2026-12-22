import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useRagIndexStore } from './ragIndex';
import { unpackVectors, type MapPoint, type Vec3 } from './vectorMap';
import type { ProjectReply, ProjectRequest } from './vectorMap.worker';

export type PlacedPoint = MapPoint & { position: Vec3 };

/** Chunks that just got a place on the map, for VaultMapScene's ping. */
export interface FreshChunks {
  positions: Vec3[];
  /** performance.now() when they appeared. */
  at: number;
}

/** World radius the projection is scaled to. */
export const MAP_RADIUS = 100;

function runWorker(request: ProjectRequest): Promise<Vec3[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./vectorMap.worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message));
    };
    worker.onmessage = (event: MessageEvent<ProjectReply>) => {
      const reply = event.data;
      if (reply.kind === 'progress') return;
      worker.terminate();
      if (reply.kind === 'done') resolve(reply.positions);
      else reject(new Error(reply.message));
    };
    worker.postMessage(request);
  });
}

/** Gives every unplaced chunk a position and saves it. Mostly new (or a first run):
 *  the whole index is projected with UMAP. Otherwise new chunks are placed among
 *  their neighbors, so the map never shifts under an edit. */
async function placeMissing(vaultRoot: string, points: MapPoint[]): Promise<void> {
  const unplacedCount = points.filter((point) => point.position === null).length;
  if (unplacedCount === 0) return;
  const { ids, vectors } = unpackVectors(await invoke<ArrayBuffer>('rag_map_vectors', { vaultRoot }));
  const positionById = new Map(points.map((point) => [point.id, point.position]));
  const isMostlyNew = unplacedCount * 2 > points.length;
  if (isMostlyNew) {
    const positions = await runWorker({ kind: 'project', vectors, radius: MAP_RADIUS });
    await invoke('rag_map_save', { vaultRoot, ids, positions: positions.flat() });
    return;
  }
  const placed = ids.flatMap((id, index) => {
    const position = positionById.get(id);
    return position ? [{ vector: vectors[index], position }] : [];
  });
  const newIndexes = ids.flatMap((id, index) => (positionById.get(id) ? [] : [index]));
  const positions = await runWorker({ kind: 'place', vectors: newIndexes.map((index) => vectors[index]), placed });
  await invoke('rag_map_save', { vaultRoot, ids: newIndexes.map((index) => ids[index]), positions: positions.flat() });
}

let placementTail: Promise<void> = Promise.resolve();

/** Two maps can be open at once (chat and settings). They take turns, and each looks again at
 *  what's missing, so the second finds the first one's positions instead of computing its own. */
function placeInTurn(vaultRoot: string, load: () => Promise<MapPoint[]>): Promise<void> {
  const turn = placementTail.then(async () => placeMissing(vaultRoot, await load()));
  placementTail = turn.catch(() => undefined); // reported by whoever asked
  return turn;
}

/** The vault map's dots, kept current: reloaded, and new chunks placed, each time the
 *  index queue (ragIndex.ts) drains. */
export function useVaultMapPoints(vaultRoot: string | null, isEnabled: boolean) {
  const [points, setPoints] = useState<PlacedPoint[] | null>(null);
  const [fresh, setFresh] = useState<FreshChunks | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Ids on the map after the last refresh; null until the first load, so a cold start doesn't ping everything. */
  const knownIdsRef = useRef<Set<number> | null>(null);
  const pending = useRagIndexStore((state) => state.pending);
  const isRunningRef = useRef(false);
  /** The queue drained again mid-refresh: run once more after, for the chunks it added. */
  const isStaleRef = useRef(false);

  const refresh = useCallback(async (): Promise<void> => {
    if (!vaultRoot) return;
    if (isRunningRef.current) {
      isStaleRef.current = true;
      return;
    }
    isRunningRef.current = true;
    isStaleRef.current = false;
    try {
      const load = () => invoke<MapPoint[]>('rag_map_points', { vaultRoot });
      const loaded = await load();
      const hasUnplaced = loaded.some((point) => point.position === null);
      if (hasUnplaced) await placeInTurn(vaultRoot, load);
      const current = hasUnplaced ? await load() : loaded;
      const placed = current.filter((point): point is PlacedPoint => point.position !== null);
      const known = knownIdsRef.current;
      const added = known ? placed.filter((point) => !known.has(point.id)) : [];
      knownIdsRef.current = new Set(placed.map((point) => point.id));
      setPoints(placed);
      if (added.length > 0) setFresh({ positions: added.map((point) => point.position), at: performance.now() });
      setError(null);
    } catch (reason: unknown) {
      console.error('[rag] vault map refresh failed', reason);
      setError(`Couldn't update the map: ${String(reason)}`);
    } finally {
      isRunningRef.current = false;
    }
    if (isStaleRef.current) await refresh();
  }, [vaultRoot]);

  useEffect(() => {
    knownIdsRef.current = null;
  }, [vaultRoot]);

  useEffect(() => {
    if (isEnabled && pending === 0) void refresh();
  }, [isEnabled, pending, refresh]);

  return { points, fresh, error };
}
