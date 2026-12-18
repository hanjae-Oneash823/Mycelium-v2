import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { SettingsPanel } from '../app/settings/SettingsPanel';
import { TrashFooterButton } from './TrashFooterButton';
import { UsageFooter } from '../agents/UsageFooter';
import { CountBadge } from '../ui/CountBadge';

interface StatusBarProps {
  vaultRoot: string;
  noteCount: number;
  unresolvedCount: number;
  /** Items currently in the bin. */
  trashCount: number;
  onOpenTrash: () => void;
  onEmptyTrash: () => void;
}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const BYTES_PER_UNIT = 1000; // decimal, matching Finder's folder sizes

function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= BYTES_PER_UNIT && unit < BYTE_UNITS.length - 1) {
    value /= BYTES_PER_UNIT;
    unit += 1;
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${BYTE_UNITS[unit]}`;
}

/** The vault folder's total size on disk, re-measured whenever the note or trash count moves. */
function useVaultSize(vaultRoot: string, noteCount: number, trashCount: number): number | null {
  const [bytes, setBytes] = useState<number | null>(null);
  useEffect(() => {
    let isCurrent = true;
    invoke<number>('vault_size', { root: vaultRoot })
      .then((size) => isCurrent && setBytes(size))
      .catch((error: unknown) => console.error('Failed to measure vault size', error));
    return () => {
      isCurrent = false;
    };
  }, [vaultRoot, noteCount, trashCount]);
  return bytes;
}

/** Terminal-prompt-style status line pinned to the bottom of the window —
 *  bracketed segments matching the `[label]` convention used throughout the
 *  sidebar panels. */
export function StatusBar({
  vaultRoot,
  noteCount,
  unresolvedCount,
  trashCount,
  onOpenTrash,
  onEmptyTrash,
}: StatusBarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const vaultBytes = useVaultSize(vaultRoot, noteCount, trashCount);

  return (
    <footer
      className="relative flex shrink-0 items-center gap-4 border-t border-t-border-subtle bg-bg-footer px-3 py-1.5 text-fg-footer"
      style={{ fontSize: 'var(--font-size-xs)' }}
    >
      <span className="truncate">[vault: {vaultRoot}]</span>
      {unresolvedCount > 0 && (
        <span className="text-accent-link-broken">
          [{unresolvedCount} unresolved {unresolvedCount === 1 ? 'link' : 'links'}]
        </span>
      )}
      <UsageFooter />
      <span className="ml-auto">
        [{noteCount} {noteCount === 1 ? 'note' : 'notes'}]
      </span>
      <span className="opacity-80" title="Total size of the vault folder on disk">
        {vaultBytes !== null && <CountBadge count={formatBytes(vaultBytes)} size="sm" tone="white" />}
      </span>
      <span>
        <TrashFooterButton trashCount={trashCount} onOpenTrash={onOpenTrash} onEmptyTrash={onEmptyTrash} />
      </span>
      <button
        type="button"
        onClick={() => setSettingsOpen((open) => !open)}
        className="text-fg-footer transition-colors duration-panel ease-panel hover:text-fg-footer-prominent"
      >
        [settings]
      </button>
      {settingsOpen && (
        <div className="absolute bottom-full right-3 z-50 mb-1">
          <SettingsPanel />
        </div>
      )}
    </footer>
  );
}
