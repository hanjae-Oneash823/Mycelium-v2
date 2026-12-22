import { useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { Check, FolderOpen } from '@phosphor-icons/react';
import { ICON_SIZE } from '../../design/icons';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { TextButton } from '../../ui/controls';
import { AUTOSAVE_SETTLE_MS, reloadWindow, settleAutosave } from '../../vault/reloadWindow';
import { formatBytes, totalBytes, useVaultUsage } from '../../vault/vaultSize';
import { getAppConfig, patchAppConfig } from '../appConfig';
import { SearchIndexSetting } from './SearchIndexSetting';
import { SettingGroup, SettingRow } from './SettingRow';
import { UnusedAttachments } from './UnusedAttachments';
import { VaultUsageBar } from './VaultUsageBar';

/** Opens another vault by reloading the window: every store, editor and index queue belongs to one
 *  vault, and a fresh start is the path the app already takes at launch. */
async function switchVault(path: string): Promise<void> {
  await settleAutosave();
  await patchAppConfig({ last_vault_path: path });
  await reloadWindow();
}

const folderName = (path: string): string => path.split('/').pop() || path;

interface VaultSectionProps {
  vaultRoot: string;
  noteCount: number;
  /** Opens a vault-relative file. */
  onOpenFile: (path: string) => void;
}

export function VaultSection({ vaultRoot, noteCount, onOpenFile }: VaultSectionProps) {
  const [recents, setRecents] = useState<string[]>([]);
  /** Picked, waiting for the confirmation. */
  const [target, setTarget] = useState<string | null>(null);
  const [isSwitching, setIsSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usage = useVaultUsage(vaultRoot, noteCount, 0);

  useEffect(() => {
    getAppConfig().then(
      (config) => setRecents(config.recent_vaults.filter((path) => path !== vaultRoot)),
      (reason: unknown) => setError(`Couldn't read recent vaults: ${String(reason)}`),
    );
  }, [vaultRoot]);

  const fail = (reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason));

  async function chooseFolder() {
    setError(null);
    try {
      const picked = await open({ directory: true, multiple: false });
      if (typeof picked === 'string' && picked !== vaultRoot) setTarget(picked);
    } catch (reason: unknown) {
      fail(reason);
    }
  }

  function confirmSwitch(path: string) {
    setTarget(null);
    setIsSwitching(true);
    switchVault(path).catch((reason: unknown) => {
      setIsSwitching(false);
      fail(reason);
    });
  }

  const size = usage ? ` · ${formatBytes(totalBytes(usage))}` : '';
  return (
    <>
      <SettingGroup>
        {/* Tinted like the active section in the nav; everything in the box belongs to this vault. */}
        <div className="border border-border-strong">
          <div className="flex items-center gap-3 border-b border-border bg-border-subtle px-4 py-3 text-[var(--fg-full)]">
            <FolderOpen size={ICON_SIZE.lg} className="shrink-0" />
            <h3 className="min-w-0 flex-1 truncate text-xl font-semibold" title={folderName(vaultRoot)}>{folderName(vaultRoot)}</h3>
            <span className="flex shrink-0 items-center gap-1.5 text-sm text-fg-prominent">
              <Check size={ICON_SIZE.sm} weight="bold" />
              Current vault
            </span>
          </div>
          <div className="px-4 [&>[data-setting-row]:last-child]:border-b-0">
            <SettingRow label="Location" description={vaultRoot} keywords="current vault folder path" error={error}>
              <TextButton onClick={() => void revealItemInDir(vaultRoot).catch(fail)}>Show in Finder</TextButton>
            </SettingRow>
            <SettingRow
              label="Contents"
              description={`${noteCount.toLocaleString()} ${noteCount === 1 ? 'note' : 'notes'}${size}`}
              keywords="size count storage notes canvases pdfs attachments other"
              isStacked
            >
              {usage && <VaultUsageBar usage={usage} />}
            </SettingRow>
            <UnusedAttachments vaultRoot={vaultRoot} settleMs={AUTOSAVE_SETTLE_MS} />
            <SearchIndexSetting vaultRoot={vaultRoot} onOpenFile={onOpenFile} />
          </div>
        </div>
      </SettingGroup>
      <SettingGroup label="Switch vault">
        <SettingRow label="Another folder" description="Open an existing vault, or start one in an empty folder." keywords="switch change vault open">
          <TextButton isDisabled={isSwitching} onClick={() => void chooseFolder()}>{isSwitching ? 'Switching…' : 'Choose folder…'}</TextButton>
        </SettingRow>
        {recents.map((path) => (
          <SettingRow key={path} label={folderName(path)} description={path} keywords="recent switch vault">
            <TextButton label={`Open ${folderName(path)}`} isDisabled={isSwitching} onClick={() => setTarget(path)}>Open</TextButton>
          </SettingRow>
        ))}
      </SettingGroup>
      {target && (
        <ConfirmDialog
          message={`Switch to "${folderName(target)}"? The window reloads, and running chats and terminals stop.`}
          confirmLabel="switch"
          onCancel={() => setTarget(null)}
          onConfirm={() => confirmSwitch(target)}
        />
      )}
    </>
  );
}
