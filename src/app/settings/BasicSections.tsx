import { useEffect, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { CLOCK_RANGES } from '../../clock/clockGeometry';
import { resetTerminalAppearance, useTerminalAppearance } from '../../terminal/terminalAppearance';
import { FONT_SIZE_OPTIONS } from '../../terminal/terminalPanelConstants';
import { TERMINAL_THEMES } from '../../terminal/terminalThemes';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { ChoiceTiles, Segmented, TextButton } from '../../ui/controls';
import { fontChoices } from './NotesSection';
import { ChoiceSetting, SettingGroup, SettingRow, SwitchSetting } from './SettingRow';
import { changeSettings, useSettingsStore } from './settingsStore';
import { DEFAULT_SETTINGS } from './settingsValues';

const INTERFACE_FONT_CHOICES = fontChoices(<>Mycelium<br />균사체</>);

export function AppearanceSection() {
  const fontFamilyId = useSettingsStore((state) => state.fontFamilyId);
  return (
    <SettingGroup>
      <ChoiceSetting
        settingKey="themeMode"
        label="Theme"
        description="System follows your Mac's light and dark setting."
        keywords="dark light mode color"
        choices={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]}
      />
      <SettingRow label="Interface font" description="Used everywhere outside your notes." keywords="typeface family" keys={['fontFamilyId']} isStacked>
        <ChoiceTiles label="Interface font" value={fontFamilyId} choices={INTERFACE_FONT_CHOICES} onChange={(id) => changeSettings({ fontFamilyId: id })} />
      </SettingRow>
      <SwitchSetting
        settingKey="isTabLineColored"
        label="Color active tab path"
        description="The active tab's outline, and the folder arrows and lines leading to it, take the workspace color."
        keywords="tab lines outline filetree file tree sidebar workspace colour"
      />
      <ChoiceSetting
        settingKey="clockRange"
        label="Timeline range"
        description="How much of the day the strip at the top shows."
        keywords="clock hours"
        choices={CLOCK_RANGES.map((range) => ({ value: range, label: range }))}
      />
      <SwitchSetting
        settingKey="isLaunchSoundOn"
        label="Launch sound"
        description="Plays with the opening animation. Stays silent when your Mac is set to reduce motion."
        keywords="audio startup splash opening mute volume"
      />
    </SettingGroup>
  );
}

export function TerminalSection() {
  const { fontSize, themeId, setFontSize, setThemeId } = useTerminalAppearance();
  return (
    <SettingGroup>
      <SettingRow label="Terminal text size" description="Applies to the terminal and to agents running in one." keywords="font">
        <Segmented
          label="Terminal text size"
          value={fontSize}
          choices={FONT_SIZE_OPTIONS.map((size) => ({ value: size, label: String(size) }))}
          onChange={setFontSize}
        />
      </SettingRow>
      <SettingRow label="Terminal colors" keywords="theme catppuccin nord phosphor" isStacked>
        <ChoiceTiles
          label="Terminal colors"
          value={themeId}
          choices={TERMINAL_THEMES.map(({ id, label, colors }) => ({
            value: id,
            label,
            sample: (
              <span aria-hidden className="flex gap-1 py-1">
                {[colors.red, colors.yellow, colors.green, colors.blue, colors.magenta].map((color, index) => (
                  <span key={index} className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
                ))}
              </span>
            ),
          }))}
          onChange={setThemeId}
        />
      </SettingRow>
    </SettingGroup>
  );
}

export function AboutSection() {
  const [version, setVersion] = useState('');
  const [isConfirming, setIsConfirming] = useState(false);
  useEffect(() => {
    getVersion().then(setVersion, (error: unknown) => console.error('Failed to read the app version', error));
  }, []);

  return (
    <SettingGroup>
      <SettingRow label="Mycelium" description={version && `Version ${version}`} keywords="version about" />
      <SettingRow
        label="Reset all settings"
        description="Puts every setting back to its default. Notes, vaults and launch commands are kept."
        keywords="defaults restore"
      >
        <TextButton isDanger onClick={() => setIsConfirming(true)}>Reset…</TextButton>
      </SettingRow>
      {isConfirming && (
        <ConfirmDialog
          message="Reset all settings to their defaults?"
          confirmLabel="reset"
          onCancel={() => setIsConfirming(false)}
          onConfirm={() => {
            changeSettings(DEFAULT_SETTINGS);
            resetTerminalAppearance();
            setIsConfirming(false);
          }}
        />
      )}
    </SettingGroup>
  );
}
