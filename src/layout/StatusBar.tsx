import { useSettingsView } from '../app/settings/settingsViewStore';
import { formatBytes, totalBytes, useVaultUsage } from '../vault/vaultSize';
import { hasWindowChrome } from './WindowChrome';
import { TrashFooterButton } from './TrashFooterButton';
import { UsageFooter } from '../agents/UsageFooter';
import { CountBadge } from '../ui/CountBadge';

interface StatusBarProps {
  vaultRoot: string;
  noteCount: number;
  /** Items currently in the bin. */
  trashCount: number;
  onOpenTrash: () => void;
  onEmptyTrash: () => void;
}

/** Terminal-prompt-style status line pinned to the bottom of the window —
 *  bracketed segments matching the `[label]` convention used throughout the
 *  sidebar panels. */
export function StatusBar({
  vaultRoot,
  noteCount,
  trashCount,
  onOpenTrash,
  onEmptyTrash,
}: StatusBarProps) {
  const toggleSettings = useSettingsView((state) => state.toggle);
  const vaultUsage = useVaultUsage(vaultRoot, noteCount, trashCount);

  return (
    <footer
      className="relative flex shrink-0 items-center gap-4 border-t border-t-border-subtle bg-bg-footer px-3 py-1.5 text-fg-footer"
      style={{ fontSize: 'var(--font-size-xs)' }}
    >
      <span className="truncate">[vault: {vaultRoot}]</span>
      <UsageFooter />
      <span className="ml-auto">
        [{noteCount} {noteCount === 1 ? 'note' : 'notes'}]
      </span>
      <span className="opacity-80" title="Total size of the vault folder on disk">
        {vaultUsage && <CountBadge count={formatBytes(totalBytes(vaultUsage))} size="sm" tone="white" />}
      </span>
      <span>
        <TrashFooterButton trashCount={trashCount} onOpenTrash={onOpenTrash} onEmptyTrash={onEmptyTrash} />
      </span>
      {/* The window chrome's gear stands in for this where there is one. */}
      {!hasWindowChrome() && (
        <button
          type="button"
          onClick={toggleSettings}
          className="text-fg-footer transition-colors duration-panel ease-panel hover:text-fg-footer-prominent"
        >
          [settings]
        </button>
      )}
    </footer>
  );
}
