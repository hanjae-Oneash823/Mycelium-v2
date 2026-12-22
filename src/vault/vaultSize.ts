import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const BYTES_PER_UNIT = 1000; // decimal, matching Finder's folder sizes

export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= BYTES_PER_UNIT && unit < BYTE_UNITS.length - 1) {
    value /= BYTES_PER_UNIT;
    unit += 1;
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${BYTE_UNITS[unit]}`;
}

/** Bytes on disk per kind of file. Mirrors the Rust `VaultUsage` (src-tauri/src/commands/vault_scan.rs). */
export interface VaultUsage {
  notes: number;
  canvases: number;
  pdfs: number;
  attachments: number;
  other: number;
}

export const totalBytes = (usage: VaultUsage): number => Object.values(usage).reduce((sum, bytes) => sum + bytes, 0);

const useMeasureRequests = create<{ count: number }>(() => ({ count: 0 }));

/** For changes that move neither count below, e.g. deleted attachments. */
export const remeasureVault = (): void => useMeasureRequests.setState(({ count }) => ({ count: count + 1 }));

const TWEEN_MS = 900;
const easeInOut = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

const blend = (from: VaultUsage, to: VaultUsage, amount: number): VaultUsage =>
  Object.fromEntries(
    (Object.keys(to) as (keyof VaultUsage)[]).map((key) => [key, from[key] + (to[key] - from[key]) * amount]),
  ) as unknown as VaultUsage;

/** Glides from the old sizes to new ones, so bars and numbers driven by the result move together. */
function useTweened(target: VaultUsage | null): VaultUsage | null {
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);
  useEffect(() => {
    const show = (next: VaultUsage | null) => {
      shownRef.current = next;
      setShown(next);
    };
    const from = shownRef.current;
    if (!from || !target || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      show(target);
      return;
    }
    let startedAt: number | null = null;
    let frame = requestAnimationFrame(function step(now) {
      startedAt ??= now;
      const progress = Math.min(1, (now - startedAt) / TWEEN_MS);
      show(progress === 1 ? target : blend(from, target, easeInOut(progress)));
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

/** What the vault folder takes up on disk, re-measured whenever the note or trash count moves. Changes are animated. */
export function useVaultUsage(vaultRoot: string, noteCount: number, trashCount: number): VaultUsage | null {
  const [usage, setUsage] = useState<VaultUsage | null>(null);
  const requests = useMeasureRequests((state) => state.count);
  useEffect(() => {
    let isCurrent = true;
    invoke<VaultUsage>('vault_usage', { root: vaultRoot })
      .then((next) => isCurrent && setUsage(next))
      .catch((error: unknown) => console.error('Failed to measure vault size', error));
    return () => {
      isCurrent = false;
    };
  }, [vaultRoot, noteCount, trashCount, requests]);
  return useTweened(usage);
}
