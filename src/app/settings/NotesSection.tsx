import type { ReactNode } from 'react';
import { FONT_FAMILY_OPTIONS } from '../../design/fontOptions';
import { ChoiceTiles, Segmented, type Choice } from '../../ui/controls';
import { ChoiceSetting, NumberSetting, SettingGroup, SettingRow, SwitchSetting } from './SettingRow';
import { changeSettings, useSettingsStore } from './settingsStore';
import { activePresetId, NOTE_PRESETS, SAME_AS_INTERFACE } from './settingsValues';

/** Fonts as tiles, `sample` set in each one's own face. */
export const fontChoices = (sample: ReactNode) => FONT_FAMILY_OPTIONS.map((option) => ({
  value: option.id,
  label: option.label,
  sample: <span aria-hidden className="text-xl" style={{ fontFamily: option.fontFamily }}>{sample}</span>,
}));

const NOTE_FONT_CHOICES: ReadonlyArray<Choice<string>> = [
  { value: SAME_AS_INTERFACE, label: 'Same as interface', sample: <span aria-hidden className="font-sans text-xl">Ag 한글</span> },
  ...fontChoices('Ag 한글'),
];

export function NotesSection() {
  const noteFontId = useSettingsStore((state) => state.noteFontId);
  const presetId = useSettingsStore(activePresetId);

  return (
    <>
      <SettingGroup label="Text">
        <SettingRow label="Note font" description="Used for note titles and text." keywords="typeface family" keys={['noteFontId']} isStacked>
          <ChoiceTiles label="Note font" value={noteFontId} choices={NOTE_FONT_CHOICES} onChange={(id) => changeSettings({ noteFontId: id })} />
        </SettingRow>
        <NumberSetting settingKey="fontSizePx" label="Text size" unit="px" keywords="font zoom" />
        <SwitchSetting settingKey="isNoteSpellcheckOn" label="Check spelling" description="Underlines misspelled words, using your Mac's dictionaries." keywords="spellcheck" />
      </SettingGroup>
      <SettingGroup label="Spacing">
        <SettingRow label="Preset" description="Sets every spacing value below at once." keywords="current compact airy density">
          <Segmented
            label="Spacing preset"
            value={presetId}
            choices={NOTE_PRESETS.map(({ id, label }) => ({ value: id, label }))}
            onChange={(id) => changeSettings(NOTE_PRESETS.find((preset) => preset.id === id)?.values ?? {})}
          />
        </SettingRow>
        <NumberSetting settingKey="noteLineHeight" label="Line height" keywords="leading" />
        <NumberSetting settingKey="noteWidthPx" label="Column width" unit="px" description="Widens further when a sidebar is hidden." keywords="measure line length" />
        <NumberSetting settingKey="noteParagraphGapPx" label="Space between paragraphs" unit="px" keywords="gap" />
        <NumberSetting settingKey="noteListGapPx" label="Space between list items" unit="px" keywords="gap bullets" />
        <NumberSetting settingKey="noteListIndentPx" label="List indent" unit="px" description="How far each nested level steps in." keywords="nesting" />
        <NumberSetting settingKey="noteHeadingAbovePct" label="Space above headings" unit="%" keywords="gap title" />
        <NumberSetting settingKey="noteHeadingBelowPct" label="Space below headings" unit="%" keywords="gap title" />
        <NumberSetting settingKey="noteHeadingSizePct" label="Heading size" unit="%" description="How much bigger headings are than text. 0% makes them the same size." keywords="scale title" />
      </SettingGroup>
      <SettingGroup label="Style">
        <ChoiceSetting
          settingKey="noteHeadingColor"
          label="Heading color"
          choices={[{ value: 'amber', label: 'Amber' }, { value: 'plain', label: 'Plain' }]}
        />
        <SwitchSetting settingKey="isHeadingNumbersOn" label="Number headings" description="Shows 1, 1.1, 1.2 before headings. Only for viewing: the note's text doesn't change." keywords="headers numbering outline automatic" />
        <ChoiceSetting
          settingKey="noteBullets"
          label="Bullets"
          description="Shapes change with each nested level."
          keywords="list marker"
          choices={[{ value: 'shapes', label: 'Shapes' }, { value: 'dots', label: 'Dots' }, { value: 'dashes', label: 'Dashes' }]}
        />
        <ChoiceSetting
          settingKey="noteQuotes"
          label="Quotes"
          keywords="blockquote"
          choices={[{ value: 'plain', label: 'Plain' }, { value: 'bar', label: 'Bar' }, { value: 'tint', label: 'Tint' }]}
        />
      </SettingGroup>
    </>
  );
}
