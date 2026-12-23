// Runnable check: `node --experimental-strip-types src/app/settings/settingsValues.check.ts`
import { acceleratorFromKeyPress, formatAccelerator, isAccelerator } from './accelerator.ts';
import { activePresetId, clampToRange, configPatchFor, DEFAULT_SETTINGS, NOTE_PRESETS, settingsFromConfig } from './settingsValues.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`settings check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

equal(settingsFromConfig({}), DEFAULT_SETTINGS, 'an old config without preferences reads as the defaults');
equal(settingsFromConfig({ theme_id: 'light', font_size_px: 20, rag_enabled: false }).themeMode, 'light', 'the old theme field carries over');

const broken = settingsFromConfig({
  font_size_px: 999,
  font_family_id: 'comic-sans',
  preferences: { noteLineHeight: 'tall', noteQuotes: 'neon', noteWidthPx: 811, captureShortcut: 'A', isNoteSpellcheckOn: 1 },
});
equal(broken.fontSizePx, 32, 'out-of-range numbers are clamped');
equal(broken.noteWidthPx, 820, 'numbers snap to a step');
equal(
  [broken.fontFamilyId, broken.noteLineHeight, broken.noteQuotes, broken.captureShortcut, broken.isNoteSpellcheckOn],
  ['inter', 1.4, 'plain', 'Cmd+Ctrl+A', false],
  'invalid values fall back to their defaults',
);
equal(settingsFromConfig({ preferences: { isTabLineColored: false } }).isTabLineColored, false, 'a switch turned off stays off');
equal(DEFAULT_SETTINGS.isHeadingNumbersOn, false, 'heading numbers start off');
equal(settingsFromConfig(configPatchFor({ isHeadingNumbersOn: true }, {})).isHeadingNumbersOn, true, 'heading numbers stay on after a restart');
equal(clampToRange(1.4, { min: 1.2, max: 2, step: 0.05 }), 1.4, 'no floating-point tail');

equal(
  configPatchFor({ themeMode: 'system', noteListGapPx: 6 }, { preferences: { noteWidthPx: 700 } }),
  { theme_id: 'system', preferences: { noteWidthPx: 700, noteListGapPx: 6 } },
  'a write keeps the preferences it does not mention',
);

for (const preset of NOTE_PRESETS) {
  const values = { ...DEFAULT_SETTINGS, ...preset.values };
  equal(settingsFromConfig({ preferences: { ...preset.values } }), values, `${preset.id} survives saving and loading`);
  equal(activePresetId(values), preset.id, `${preset.id} is recognized as active`);
}
equal(activePresetId({ ...DEFAULT_SETTINGS, noteListGapPx: 5 }), null, 'a hand-changed value matches no preset');

const press = (code: string, held: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>>) =>
  acceleratorFromKeyPress({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...held });
equal(press('KeyK', { metaKey: true, ctrlKey: true }), { accelerator: 'Ctrl+Cmd+K' }, 'a letter with two modifiers');
equal(press('MetaLeft', { metaKey: true }), null, 'modifiers alone keep waiting');
equal('error' in (press('KeyC', { metaKey: true }) ?? {}), true, 'one modifier is refused');
equal('error' in (press('Escape', { metaKey: true, altKey: true }) ?? {}), true, 'unsupported keys are refused');
equal(formatAccelerator('Cmd+Ctrl+A'), '⌃⌘A', 'macOS modifier order');
equal([isAccelerator('Cmd+Cmd+A'), isAccelerator('Cmd+Ctrl+F12'), isAccelerator('Cmd+Ctrl+')], [false, true, false], 'validation');

console.log('settings check ok');
