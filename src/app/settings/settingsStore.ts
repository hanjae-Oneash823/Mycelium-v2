import { create } from 'zustand';
import { getAppConfig, patchAppConfig, updateAppConfig } from '../appConfig';
import type { ClockRange } from '../../clock/clockGeometry';
import { findFontFamily } from '../../design/fontOptions';
import { refreshOpenEditors } from '../../editor/editorRegistry';
import {
  configPatchFor,
  DEFAULT_SETTINGS,
  SAME_AS_INTERFACE,
  settingsFromConfig,
  type SettingKey,
  type SettingsValues,
} from './settingsValues';

const DEFAULT_SIDEBAR_WIDTH_PX = 256;

type ThemeId = 'dark' | 'light';

interface SettingsState extends SettingsValues {
  /** The theme on screen: `themeMode` with "system" resolved. */
  themeId: ThemeId;
  /** Why a setting's last save failed (its value is back to the saved one by then). */
  errors: Partial<Record<SettingKey, string>>;
  initFromConfig: () => Promise<void>;
  /** Applies `patch` at once and saves it. If saving fails, the old values come back and this rejects. */
  update: (patch: Partial<SettingsValues>) => Promise<void>;
  setTheme: (id: ThemeId) => Promise<void>;
  setClockRange: (range: ClockRange) => Promise<void>;
  setRagEnabled: (isEnabled: boolean) => Promise<void>;
  setSidebarWidthLeft: (widthPx: number) => Promise<void>;
  setSidebarWidthRight: (widthPx: number) => Promise<void>;
}

const systemLight = window.matchMedia('(prefers-color-scheme: light)');

function resolveTheme(mode: SettingsValues['themeMode']): ThemeId {
  if (mode !== 'system') return mode;
  return systemLight.matches ? 'light' : 'dark';
}

/** Puts the values on the root element. Every consumer (Tailwind, the CM6 theme, widget inline
 *  styles) reads these custom properties, so nothing has to be told to re-render. tokens.css holds
 *  the same defaults, so there's no flash before this first runs. */
function applySettings(values: SettingsValues): void {
  const root = document.documentElement;
  const interfaceFont = findFontFamily(values.fontFamilyId);
  const noteFont = values.noteFontId === SAME_AS_INTERFACE ? interfaceFont : findFontFamily(values.noteFontId);
  const properties: Record<string, string> = {
    '--font-family': interfaceFont.fontFamily,
    '--font-family-mono': interfaceFont.monoFontFamily,
    '--font-family-note': noteFont.fontFamily,
    '--font-size-base': `${values.fontSizePx}px`,
    '--chat-text-scale': String(values.chatTextScalePct / 100),
    '--note-line-height': String(values.noteLineHeight),
    '--width-content-base': `${values.noteWidthPx}px`,
    '--space-line-gap': `${values.noteParagraphGapPx}px`,
    '--space-line-gap-list': `${values.noteListGapPx}px`,
    '--space-list-indent': `${values.noteListIndentPx}px`,
    '--note-heading-above': String(values.noteHeadingAbovePct / 100),
    '--note-heading-below': String(values.noteHeadingBelowPct / 100),
    '--note-heading-size': String(values.noteHeadingSizePct / 100),
    '--note-heading-number-display': values.isHeadingNumbersOn ? 'inline' : 'none',
  };
  for (const [name, value] of Object.entries(properties)) root.style.setProperty(name, value);
  // tokens.css and noteStyles.css key whole palettes and shapes off these.
  root.dataset.theme = resolveTheme(values.themeMode);
  root.dataset.tabLines = values.isTabLineColored ? 'colored' : 'plain';
  root.dataset.noteHeadings = values.noteHeadingColor;
  root.dataset.noteBullets = values.noteBullets;
  root.dataset.noteQuotes = values.noteQuotes;
  root.dataset.codeLineNumbers = values.isCodeLineNumbersOn ? 'on' : 'off';
  refreshOpenEditors();
}

/** The values on disk, to return to when a save fails. */
let saved: SettingsValues = DEFAULT_SETTINGS;
let unsaved: Partial<SettingsValues> = {};
let saving: Promise<void> | null = null;

export const useSettingsStore = create<SettingsState>((set, get) => {
  /** Applies `patch` to the screen and the store. */
  function show(patch: Partial<SettingsValues>): void {
    const values = { ...get(), ...patch };
    applySettings(values);
    set({ ...patch, themeId: resolveTheme(values.themeMode) });
  }

  /** Saves until nothing is left. Changes made meanwhile (a slider drag) go into the next round together. */
  async function saveAll(): Promise<void> {
    let failure: unknown = null;
    while (Object.keys(unsaved).length > 0) {
      const batch = unsaved;
      unsaved = {};
      const keys = Object.keys(batch) as SettingKey[];
      try {
        await updateAppConfig((current) => configPatchFor(batch, current));
        saved = { ...saved, ...batch };
        set({ errors: Object.fromEntries(Object.entries(get().errors).filter(([key]) => !keys.includes(key as SettingKey))) });
      } catch (error: unknown) {
        failure = error;
        console.error('Failed to save settings', error);
        // A newer change to the same setting is still to be saved: leave that one on screen.
        const reverted = keys.filter((key) => !(key in unsaved));
        show(Object.fromEntries(reverted.map((key) => [key, saved[key]])) as Partial<SettingsValues>);
        const message = `Couldn't save: ${error instanceof Error ? error.message : String(error)}`;
        set({ errors: { ...get().errors, ...Object.fromEntries(reverted.map((key) => [key, message])) } });
      }
    }
    saving = null;
    if (failure) throw failure;
  }

  const update = (patch: Partial<SettingsValues>): Promise<void> => {
    show(patch);
    unsaved = { ...unsaved, ...patch };
    saving ??= saveAll();
    return saving;
  };

  systemLight.addEventListener('change', () => {
    if (get().themeMode === 'system') show({});
  });

  return {
    ...DEFAULT_SETTINGS,
    themeId: resolveTheme(DEFAULT_SETTINGS.themeMode),
    errors: {},

    initFromConfig: async () => {
      const config = await getAppConfig();
      saved = settingsFromConfig(config);
      show(saved);
      const root = document.documentElement.style;
      root.setProperty('--width-sidebar-left', `${config.sidebar_width_left ?? DEFAULT_SIDEBAR_WIDTH_PX}px`);
      root.setProperty('--width-sidebar-right', `${config.sidebar_width_right ?? DEFAULT_SIDEBAR_WIDTH_PX}px`);
    },

    update,
    setTheme: (id) => update({ themeMode: id }),
    setClockRange: (range) => update({ clockRange: range }),
    setRagEnabled: (isEnabled) => update({ isRagEnabled: isEnabled }),

    // No local state for either: the CSS var ResizeHandle set live during the drag is the only UI
    // that needs the width, so this just persists the final value.
    setSidebarWidthLeft: async (widthPx) => {
      await patchAppConfig({ sidebar_width_left: widthPx });
    },
    setSidebarWidthRight: async (widthPx) => {
      await patchAppConfig({ sidebar_width_right: widthPx });
    },
  };
});

/** For controls: the error is already on the setting's row, so there is nothing left to handle. */
export function changeSettings(patch: Partial<SettingsValues>): void {
  useSettingsStore.getState().update(patch).catch(() => undefined);
}
