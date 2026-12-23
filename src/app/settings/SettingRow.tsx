import { createContext, useContext, type ReactNode } from 'react';
import { ArrowCounterClockwise } from '@phosphor-icons/react';
import { ICON_SIZE } from '../../design/icons';
import { Segmented, Slider, Switch, type Choice } from '../../ui/controls';
import { changeSettings, useSettingsStore } from './settingsStore';
import { clampToRange, DEFAULT_SETTINGS, NUMBER_RANGES, type NumberSettingKey, type SettingKey, type SettingsValues } from './settingsValues';

/** The search text ('' = not searching). Rows filter themselves by it. */
export const SettingsSearch = createContext('');

/** Marks the part of `text` that matches the search. */
function Highlighted({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query) : -1;
  if (at === -1) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-fg-prominent text-bg">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

interface SettingRowProps {
  label: string;
  description?: string;
  /** More words to find it by. */
  keywords?: string;
  /** The values this row owns: drives the reset arrow and the save error. */
  keys?: readonly SettingKey[];
  /** Puts the control on its own line, for wide ones. */
  isStacked?: boolean;
  /** Lines the text up with the top of a tall control instead of its middle. */
  isTopAligned?: boolean;
  /** Red title, for rows that delete things. */
  isDanger?: boolean;
  /** Shown before any save error, for rows that do more than set a value. */
  error?: string | null;
  /** Between the title and the description. */
  above?: ReactNode;
  /** More under the description, beside the control. */
  below?: ReactNode;
  children?: ReactNode;
}

export function SettingRow({ label, description, keywords = '', keys = [], isStacked = false, isTopAligned = false, isDanger = false, error, above, below, children }: SettingRowProps) {
  const query = useContext(SettingsSearch);
  const isChanged = useSettingsStore((state) => keys.some((key) => state[key] !== DEFAULT_SETTINGS[key]));
  const saveError = useSettingsStore((state) => keys.map((key) => state.errors[key]).find(Boolean));
  if (query && !`${label} ${description ?? ''} ${keywords}`.toLowerCase().includes(query)) return null;

  const shownError = error ?? saveError;
  const reset = () => changeSettings(Object.fromEntries(keys.map((key) => [key, DEFAULT_SETTINGS[key]])));

  return (
    <div
      data-setting-row
      className={`flex border-b border-border-subtle py-3 ${
        isStacked ? 'flex-col gap-3' : `flex-wrap justify-between gap-x-6 gap-y-2 ${isTopAligned ? 'items-start' : 'items-center'}`
      }`}
    >
      <div className={isStacked ? '' : 'min-w-[11rem] flex-1'}>
        <div className={`flex items-center gap-1.5 text-lg font-semibold ${isDanger ? 'text-accent-link-broken' : 'text-[var(--fg-full)]'}`}>
          <span><Highlighted text={label} query={query} /></span>
          {keys.length > 0 && (
            // Always takes its space, so the row doesn't shift when it appears.
            <button
              type="button"
              onClick={reset}
              title="Reset to default"
              aria-label={`Reset ${label} to default`}
              className={`flex h-5 w-5 items-center justify-center text-fg-faint transition-[opacity,color] duration-hover ease-panel hover:text-fg-prominent focus-visible:outline focus-visible:outline-1 focus-visible:outline-[var(--fg-prominent)] ${
                isChanged ? 'opacity-100' : 'invisible opacity-0'
              }`}
            >
              <ArrowCounterClockwise size={ICON_SIZE.sm} />
            </button>
          )}
        </div>
        {above}
        {description && (
          <p className={`mt-0.5 text-sm text-fg-muted ${isStacked ? '' : 'max-w-[34rem]'}`}>
            <Highlighted text={description} query={query} />
          </p>
        )}
        {shownError && <p role="alert" className="mt-1 text-sm text-accent-link-broken">{shownError}</p>}
        {below}
      </div>
      {children}
    </div>
  );
}

/** A titled run of rows. Hides itself when a search leaves it empty (settings.css). */
export function SettingGroup({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <section className="settings-group pb-6">
      {label && <h3 className="border-b border-border pb-2 text-sm text-fg-muted">{label}</h3>}
      {children}
    </section>
  );
}

interface BoundRowProps {
  label: string;
  description?: string;
  keywords?: string;
}

export function NumberSetting({ settingKey, unit, ...row }: BoundRowProps & { settingKey: NumberSettingKey; unit?: string }) {
  const value = useSettingsStore((state) => state[settingKey]);
  const range = NUMBER_RANGES[settingKey];
  return (
    <SettingRow {...row} keys={[settingKey]}>
      <Slider
        label={row.label}
        value={value}
        {...range}
        unit={unit}
        onChange={(next) => changeSettings({ [settingKey]: clampToRange(next, range) })}
      />
    </SettingRow>
  );
}

interface ChoiceSettingProps<K extends SettingKey> extends BoundRowProps {
  settingKey: K;
  choices: ReadonlyArray<Choice<SettingsValues[K] & string>>;
}

export function ChoiceSetting<K extends SettingKey>({ settingKey, choices, ...row }: ChoiceSettingProps<K>) {
  const value = useSettingsStore((state) => state[settingKey]) as SettingsValues[K] & string;
  return (
    <SettingRow {...row} keys={[settingKey]}>
      <Segmented
        label={row.label}
        value={value}
        choices={choices}
        onChange={(next) => changeSettings({ [settingKey]: next } as Partial<SettingsValues>)}
      />
    </SettingRow>
  );
}

export function SwitchSetting({ settingKey, ...row }: BoundRowProps & { settingKey: 'isLaunchSoundOn' | 'isNoteSpellcheckOn' | 'isHeadingNumbersOn' | 'isTabLineColored' }) {
  const isOn = useSettingsStore((state) => state[settingKey]);
  return (
    <SettingRow {...row} keys={[settingKey]}>
      <Switch label={row.label} isOn={isOn} onChange={(next) => changeSettings({ [settingKey]: next })} />
    </SettingRow>
  );
}
