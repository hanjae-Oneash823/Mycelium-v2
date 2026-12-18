// Pure helpers for the vault map (VaultMapBox.tsx): reading the vector buffer from
// `rag_map_vectors`, scaling the UMAP output, placing new chunks and the query dot.
import type { RetrievalTrace, SearchHit } from './ragContext.ts';

export type Vec3 = [number, number, number];

/** Mirrors the Rust `MapPoint` (rag_map.rs). */
export interface MapPoint {
  id: number;
  sourcePath: string;
  sourceKind: string;
  locator: string;
  preview: string;
  position: Vec3 | null;
}

export interface PackedVectors {
  ids: number[];
  vectors: number[][];
}

/** `[n: u32][dims: u32][ids: n × i64][vectors: n × dims × f32]`, little-endian (rag_map.rs `pack_vectors`). */
export function unpackVectors(buffer: ArrayBuffer): PackedVectors {
  const view = new DataView(buffer);
  const count = view.getUint32(0, true);
  const dims = view.getUint32(4, true);
  const ids = Array.from({ length: count }, (_, index) => Number(view.getBigInt64(8 + index * 8, true)));
  const valuesStart = 8 + count * 8;
  const vectors = Array.from({ length: count }, (_, index) =>
    Array.from({ length: dims }, (_, dim) => view.getFloat32(valuesStart + (index * dims + dim) * 4, true)),
  );
  return { ids, vectors };
}

/** Centers the points on the origin and scales the farthest one to `radius`. */
export function fitToRadius(positions: Vec3[], radius: number): Vec3[] {
  if (positions.length === 0) return [];
  const center = [0, 1, 2].map((axis) => positions.reduce((sum, point) => sum + point[axis], 0) / positions.length);
  const centered = positions.map((point): Vec3 => [point[0] - center[0], point[1] - center[1], point[2] - center[2]]);
  const extent = Math.max(...centered.map((point) => Math.hypot(...point)));
  const scale = extent > 0 ? radius / extent : 1;
  return centered.map((point): Vec3 => [point[0] * scale, point[1] * scale, point[2] * scale]);
}

/** Below this many points UMAP has no neighborhoods to learn from: lay them on a circle. */
export const MIN_UMAP_POINTS = 6;

export function circleLayout(count: number): Vec3[] {
  return Array.from({ length: count }, (_, index): Vec3 => {
    const angle = (index / Math.max(count, 1)) * Math.PI * 2;
    return [Math.cos(angle), 0, Math.sin(angle)];
  });
}

/** Where a query sits: the score-weighted average of its hits' positions
 *  (avoids a UMAP transform). Null when none of its hits is on the map yet. */
export function queryPosition(hits: SearchHit[], positionById: Map<number, Vec3>): Vec3 | null {
  let total = 0;
  const sum: Vec3 = [0, 0, 0];
  for (const hit of hits) {
    const position = positionById.get(hit.id);
    if (!position) continue;
    total += hit.score;
    for (const axis of [0, 1, 2]) sum[axis] += position[axis] * hit.score;
  }
  return total > 0 ? [sum[0] / total, sum[1] / total, sum[2] / total] : null;
}

/** Neighbors a new chunk is placed among. */
export const PLACE_NEIGHBORS = 5;

/** Where a chunk the projection never saw goes: the similarity-weighted average of its
 *  most similar placed chunks, so the map stays still instead of re-running UMAP.
 *  Vectors are unit length, so the dot product is the cosine similarity. */
export function placeByNeighbors(vector: number[], placed: { vector: number[]; position: Vec3 }[]): Vec3 {
  const nearest = placed
    .map((point) => ({ position: point.position, similarity: point.vector.reduce((sum, value, dim) => sum + value * vector[dim], 0) }))
    .sort((left, right) => right.similarity - left.similarity)
    .slice(0, PLACE_NEIGHBORS);
  const weights = nearest.map((point) => Math.max(point.similarity, 0));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total === 0) return nearest[0]?.position ?? [0, 0, 0];
  const axis = (index: number) => nearest.reduce((sum, point, rank) => sum + point.position[index] * weights[rank], 0) / total;
  return [axis(0), axis(1), axis(2)];
}

/** Hits revealed `elapsedMs` after a search arrived: the first at once, then one per tick
 *  (the same pace as the chat's search box, SearchTrace.tsx). */
export function revealedCount(elapsedMs: number, hitCount: number, tickMs: number): number {
  if (elapsedMs < 0) return 0;
  return Math.min(hitCount, Math.floor(elapsedMs / tickMs) + 1);
}

/** Deterministic random numbers, so recomputing an unchanged index gives the same map. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A search in words, for the map's caption: `"query" → top-file.md +4`. */
export function describeSearch(trace: RetrievalTrace): string {
  const [top, ...rest] = trace.hits;
  if (!top) return `“${trace.query}” → no hits`;
  const fileName = top.sourcePath.split('/').pop() || top.sourcePath;
  return `“${trace.query}” → ${fileName}${rest.length > 0 ? ` +${rest.length}` : ''}`;
}
