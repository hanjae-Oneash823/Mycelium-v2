import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { PencilSimple, Trash } from '@phosphor-icons/react';
import { ICON_SIZE } from '../../design/icons';
import { switchVaultSearch } from '../../rag/ragIndex';
import { PresetForm, PresetIcon } from '../../terminal/TerminalPresetBar';
import { isRiskyCommand, useTerminalPresets, type TerminalPreset } from '../../terminal/terminalPresets';
import { Switch, TextButton } from '../../ui/controls';
import { NumberSetting, SettingGroup, SettingRow } from './SettingRow';
import { useSettingsStore } from './settingsStore';

/** One-time consent to put the app's tools in agy's own config (src-tauri/src/commands/agy_mcp.rs). */
function AgyToolsSetting() {
  const [status, setStatus] = useState<'checking' | 'off' | 'connecting' | 'on'>('checking');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    invoke<boolean>('agy_mcp_connected').then(
      (isOn) => setStatus(isOn ? 'on' : 'off'),
      (reason: unknown) => {
        setStatus('off');
        setError(`Couldn't check the connection: ${String(reason)}`);
      },
    );
  }, []);
  const connect = () => {
    setStatus('connecting');
    setError(null);
    invoke('agy_mcp_connect').then(
      () => setStatus('on'),
      (reason: unknown) => {
        setStatus('off');
        setError(`Couldn't connect: ${String(reason)}`);
      },
    );
  };
  return (
    <SettingRow
      label="Vault tools for agy"
      description='Lets agy search your vault, in new chats. Adds an "auxin" server to ~/.gemini/config/mcp_config.json.'
      keywords="antigravity gemini mcp connect"
      error={error}
    >
      {status === 'on' ? (
        <span className="text-sm text-fg-prominent">Connected</span>
      ) : (
        <TextButton isDisabled={status !== 'off'} onClick={connect}>{status === 'connecting' ? 'Connecting…' : 'Connect'}</TextButton>
      )}
    </SettingRow>
  );
}

function VaultSearchSetting({ vaultRoot }: { vaultRoot: string }) {
  const isRagEnabled = useSettingsStore((state) => state.isRagEnabled);
  const [error, setError] = useState<string | null>(null);
  const change = (isOn: boolean) => {
    setError(null);
    switchVaultSearch(isOn, vaultRoot).catch((reason: unknown) => setError(`Couldn't switch vault search: ${String(reason)}`));
  };
  return (
    <SettingRow
      label="Vault search in chats"
      description="Sends relevant notes along with your messages. Off also stops indexing."
      keywords="rag embeddings index"
      error={error}
    >
      <Switch label="Vault search in chats" isOn={isRagEnabled} onChange={change} />
    </SettingRow>
  );
}

const ICON_BUTTON_CLASS =
  'flex h-6 w-6 shrink-0 items-center justify-center text-fg-faint transition-colors duration-panel ease-panel hover:bg-border-subtle hover:text-fg-prominent focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--fg-prominent)]';

function LaunchCommands() {
  const { presets, add, update, remove, reset } = useTerminalPresets();
  // `null`: closed · 'new': adding · a preset: editing it.
  const [form, setForm] = useState<TerminalPreset | 'new' | null>(null);
  const closeForm = () => setForm(null);

  return (
    <SettingRow
      label="Launch commands"
      description="The buttons that start an agent. Red ones skip the agent's permission prompts."
      keywords="presets claude codex agy terminal"
      isStacked
    >
      <div
        className="flex flex-col"
        // Esc in the form cancels the form, not the page.
        onKeyDown={(event) => { if (form && event.key === 'Escape') event.stopPropagation(); }}
      >
        {presets.map((preset) =>
          form !== 'new' && form?.id === preset.id ? (
            <div key={preset.id} className="border-b border-border-subtle py-2">
              <PresetForm
                initial={preset}
                onCancel={closeForm}
                onSave={(label, command) => { update(preset.id, label, command); closeForm(); }}
              />
            </div>
          ) : (
            <div key={preset.id} className="flex items-center gap-3 border-b border-border-subtle py-1.5 text-sm">
              <span className="flex w-4 justify-center"><PresetIcon command={preset.command} /></span>
              <span className={`w-28 shrink-0 truncate ${isRiskyCommand(preset.command) ? 'text-accent-danger' : 'text-fg-prominent'}`}>{preset.label}</span>
              <code className="min-w-0 flex-1 truncate font-mono text-xs text-fg-muted" title={preset.command}>{preset.command}</code>
              <button type="button" className={ICON_BUTTON_CLASS} aria-label={`Edit ${preset.label}`} title="Edit" onClick={() => setForm(preset)}>
                <PencilSimple size={ICON_SIZE.md} />
              </button>
              <button type="button" className={ICON_BUTTON_CLASS} aria-label={`Remove ${preset.label}`} title="Remove" onClick={() => remove(preset.id)}>
                <Trash size={ICON_SIZE.md} />
              </button>
            </div>
          ),
        )}
        {form === 'new' && (
          <div className="py-2">
            <PresetForm initial={{ label: '', command: '' }} onCancel={closeForm} onSave={(label, command) => { add(label, command); closeForm(); }} />
          </div>
        )}
        <div className="flex gap-2 pt-3">
          <TextButton isDisabled={form === 'new'} onClick={() => setForm('new')}>Add command</TextButton>
          <TextButton onClick={() => { reset(); closeForm(); }}>Restore defaults</TextButton>
        </div>
      </div>
    </SettingRow>
  );
}

export function AgentsSection({ vaultRoot }: { vaultRoot: string }) {
  return (
    <SettingGroup>
      <NumberSetting settingKey="chatTextScalePct" label="Chat text size" unit="%" keywords="font zoom" />
      <VaultSearchSetting vaultRoot={vaultRoot} />
      <AgyToolsSetting />
      <LaunchCommands />
    </SettingGroup>
  );
}
