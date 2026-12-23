// Every value the Settings page can change: its type, default, validation, and
// where it lives in the app config. Pure, so settingsValues.check.ts can run it.
import { CLOCK_RANGES, DEFAULT_CLOCK_RANGE, type ClockRange } from '../../clock/clockGeometry.ts';
import {
  DEFAULT_FONT_FAMILY_ID,
  DEFAULT_FONT_SIZE_PX,
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_PX_MAX,
  FONT_SIZE_PX_MIN,
} from '../../design/fontOptions.ts';
import type { AppConfig } from '../appConfig';
import { isAccelerator } from './accelerator.ts';

/** Note font id meaning "whatever the interface font is". */
export const SAME_AS_INTERFACE = 'interface';

export const THEME_MODES = ['dark', 'light', 'system'] as const;
export const HEADING_COLORS = ['amber', 'plain'] as const;
export const BULLET_STYLES = ['shapes', 'dots', 'dashes'] as const;
export const QUOTE_STYLES = ['plain', 'bar', 'tint'] as const;

export interface SettingsValues {
  themeMode: (typeof THEME_MODES)[number];
  /** Interface font. */
  fontFamilyId: string;
  /** The active tab's outline and the folder carets and lines leading to it take the workspace color; off leaves them grey. */
  isTabLineColored: boolean;
  /** The sound that plays with the launch splash. */
  isLaunchSoundOn: boolean;
  /** Note text size. */
  fontSizePx: number;
  /** How much time the top clock strip shows. */
  clockRange: ClockRange;
  /** Agent chat text size, percent of default. */
  chatTextScalePct: number;
  /** Vault search in the agent chat; off also stops indexing (rag/ragIndex.ts). */
  isRagEnabled: boolean;
  noteFontId: string;
  noteLineHeight: number;
  /** Text column with both sidebars open; hiding one widens it further (tokens.css). */
  noteWidthPx: number;
  isNoteSpellcheckOn: boolean;
  /** Toggled from any code block's toolbar; applies to all of them. */
  isCodeLineNumbersOn: boolean;
  noteParagraphGapPx: number;
  noteListGapPx: number;
  noteListIndentPx: number;
  /** Percent of each heading level's own gap. */
  noteHeadingAbovePct: number;
  noteHeadingBelowPct: number;
  noteHeadingColor: (typeof HEADING_COLORS)[number];
  /** How far headings grow past body size; 0 = same size, 100 = the default steps. */
  noteHeadingSizePct: number;
  /** Shows outline numbers (1, 1.1) before headings; never written into the note. */
  isHeadingNumbersOn: boolean;
  noteBullets: (typeof BULLET_STYLES)[number];
  noteQuotes: (typeof QUOTE_STYLES)[number];
  captureShortcut: string;
  fileFinderShortcut: string;
}

export type SettingKey = keyof SettingsValues;

export const DEFAULT_SETTINGS: SettingsValues = {
  themeMode: 'dark',
  fontFamilyId: DEFAULT_FONT_FAMILY_ID,
  isTabLineColored: true,
  isLaunchSoundOn: true,
  fontSizePx: DEFAULT_FONT_SIZE_PX,
  clockRange: DEFAULT_CLOCK_RANGE,
  chatTextScalePct: 100,
  isRagEnabled: true,
  noteFontId: SAME_AS_INTERFACE,
  noteLineHeight: 1.4,
  noteWidthPx: 800,
  isNoteSpellcheckOn: false,
  isCodeLineNumbersOn: false,
  noteParagraphGapPx: 12,
  noteListGapPx: 4,
  noteListIndentPx: 24,
  noteHeadingAbovePct: 100,
  noteHeadingBelowPct: 100,
  noteHeadingColor: 'amber',
  noteHeadingSizePct: 100,
  isHeadingNumbersOn: false,
  noteBullets: 'shapes',
  noteQuotes: 'plain',
  captureShortcut: 'Cmd+Ctrl+A',
  fileFinderShortcut: 'Cmd+Ctrl+F',
};

export const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as SettingKey[];

export interface NumberRange {
  min: number;
  max: number;
  step: number;
}

/** Shared by validation and the sliders, so a slider can't offer a value that gets rejected. */
export const NUMBER_RANGES = {
  fontSizePx: { min: FONT_SIZE_PX_MIN, max: FONT_SIZE_PX_MAX, step: 1 },
  chatTextScalePct: { min: 80, max: 160, step: 5 },
  noteLineHeight: { min: 1.2, max: 2, step: 0.05 },
  noteWidthPx: { min: 560, max: 1200, step: 20 },
  noteParagraphGapPx: { min: 0, max: 32, step: 1 },
  noteListGapPx: { min: 0, max: 16, step: 1 },
  noteListIndentPx: { min: 12, max: 48, step: 2 },
  noteHeadingAbovePct: { min: 0, max: 200, step: 10 },
  noteHeadingBelowPct: { min: 0, max: 300, step: 10 },
  noteHeadingSizePct: { min: 0, max: 160, step: 10 },
} satisfies Partial<Record<SettingKey, NumberRange>>;

export type NumberSettingKey = keyof typeof NUMBER_RANGES;

const FONT_IDS = FONT_FAMILY_OPTIONS.map((option) => option.id);

const CHOICES: Partial<Record<SettingKey, readonly string[]>> = {
  themeMode: THEME_MODES,
  fontFamilyId: FONT_IDS,
  noteFontId: [SAME_AS_INTERFACE, ...FONT_IDS],
  clockRange: CLOCK_RANGES,
  noteHeadingColor: HEADING_COLORS,
  noteBullets: BULLET_STYLES,
  noteQuotes: QUOTE_STYLES,
};

/** Nearest allowed value: inside the range and on a step (without 1.4000000000000001). */
export function clampToRange(value: number, { min, max, step }: NumberRange): number {
  const stepped = min + Math.round((value - min) / step) * step;
  return Number(Math.min(max, Math.max(min, stepped)).toFixed(2));
}

/** A saved (possibly hand-edited or outdated) value back to a usable one. */
function validated(key: SettingKey, raw: unknown): unknown {
  const fallback = DEFAULT_SETTINGS[key];
  if (key in NUMBER_RANGES) {
    return typeof raw === 'number' && Number.isFinite(raw) ? clampToRange(raw, NUMBER_RANGES[key as NumberSettingKey]) : fallback;
  }
  const choices = CHOICES[key];
  if (choices) return choices.some((choice) => choice === raw) ? raw : fallback;
  if (typeof fallback === 'boolean') return typeof raw === 'boolean' ? raw : fallback;
  return isAccelerator(raw) ? raw : fallback;
}

/** Settings that had their own config field before `preferences` existed; they stay there. */
const CONFIG_FIELDS: Partial<Record<SettingKey, keyof AppConfig>> = {
  themeMode: 'theme_id',
  fontFamilyId: 'font_family_id',
  fontSizePx: 'font_size_px',
  clockRange: 'clock_range',
  chatTextScalePct: 'chat_text_scale_pct',
  isRagEnabled: 'rag_enabled',
};

export function settingsFromConfig(config: Partial<AppConfig>): SettingsValues {
  const read = (key: SettingKey) => {
    const field = CONFIG_FIELDS[key];
    return validated(key, field ? config[field] : config.preferences?.[key]);
  };
  return Object.fromEntries(SETTING_KEYS.map((key) => [key, read(key)])) as unknown as SettingsValues;
}

/** The config fields to write for `patch`, keeping the preferences it doesn't mention. */
export function configPatchFor(patch: Partial<SettingsValues>, current: Partial<AppConfig>): Partial<AppConfig> {
  const entries = Object.entries(patch) as [SettingKey, unknown][];
  const own = entries.flatMap(([key, value]) => (CONFIG_FIELDS[key] ? [[CONFIG_FIELDS[key], value]] : []));
  const rest = entries.filter(([key]) => !CONFIG_FIELDS[key]);
  return { ...Object.fromEntries(own), preferences: { ...current.preferences, ...Object.fromEntries(rest) } };
}

type PresetValues = Pick<
  SettingsValues,
  | 'noteLineHeight'
  | 'noteWidthPx'
  | 'noteParagraphGapPx'
  | 'noteListGapPx'
  | 'noteListIndentPx'
  | 'noteHeadingAbovePct'
  | 'noteHeadingBelowPct'
  | 'noteHeadingSizePct'
>;

const CURRENT_PRESET: PresetValues = {
  noteLineHeight: DEFAULT_SETTINGS.noteLineHeight,
  noteWidthPx: DEFAULT_SETTINGS.noteWidthPx,
  noteParagraphGapPx: DEFAULT_SETTINGS.noteParagraphGapPx,
  noteListGapPx: DEFAULT_SETTINGS.noteListGapPx,
  noteListIndentPx: DEFAULT_SETTINGS.noteListIndentPx,
  noteHeadingAbovePct: DEFAULT_SETTINGS.noteHeadingAbovePct,
  noteHeadingBelowPct: DEFAULT_SETTINGS.noteHeadingBelowPct,
  noteHeadingSizePct: DEFAULT_SETTINGS.noteHeadingSizePct,
};

/** Spacing presets. Font, text size and colors are left alone. */
export const NOTE_PRESETS: ReadonlyArray<{ id: string; label: string; values: PresetValues }> = [
  { id: 'current', label: 'Current', values: CURRENT_PRESET },
  {
    id: 'compact',
    label: 'Compact',
    values: {
      noteLineHeight: 1.3, noteWidthPx: 860, noteParagraphGapPx: 7, noteListGapPx: 1,
      noteListIndentPx: 20, noteHeadingAbovePct: 60, noteHeadingBelowPct: 60, noteHeadingSizePct: 70,
    },
  },
  {
    id: 'airy',
    label: 'Airy',
    values: {
      noteLineHeight: 1.65, noteWidthPx: 720, noteParagraphGapPx: 19, noteListGapPx: 9,
      noteListIndentPx: 28, noteHeadingAbovePct: 130, noteHeadingBelowPct: 150, noteHeadingSizePct: 110,
    },
  },
];

/** The preset the values match exactly, or null once any of them was changed by hand. */
export function activePresetId(values: SettingsValues): string | null {
  const isMatch = (preset: PresetValues) =>
    (Object.keys(preset) as (keyof PresetValues)[]).every((key) => preset[key] === values[key]);
  return NOTE_PRESETS.find((preset) => isMatch(preset.values))?.id ?? null;
}
