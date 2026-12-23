import { useEffect, useState, type KeyboardEvent } from 'react';
import { acceleratorFromKeyPress, formatAccelerator } from './accelerator';
import { SettingGroup, SettingRow } from './SettingRow';
import { changeSettings, useSettingsStore } from './settingsStore';
import { useGlobalShortcutStatus, type GlobalShortcutKey } from './useGlobalShortcut';

interface ShortcutGroup {
  label: string;
  shortcuts: ReadonlyArray<[name: string, keys: string]>;
}

/** The in-app shortcuts. Their handlers live with the features; update this list along with them. */
const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    label: 'App',
    shortcuts: [
      ['Settings', '⌘ ,'],
      ['Planner', '⌘ P'],
      ['Health & habits', '⌘ H'],
      ['Focus mode', '⌘ .'],
      ['Show or hide left sidebar', '⌘ S'],
      ['Show or hide right panel', '⌘ D'],
      ['Zoom the timeline', '⌘ scroll'],
    ],
  },
  {
    label: 'Tabs and workspaces',
    shortcuts: [
      ['Go to tab 1–9', '⌘ 1–9'],
      ['Previous or next tab', '⌘ ↑ ↓'],
      ['Previous or next workspace', '⌘ ← →'],
    ],
  },
  {
    label: 'Notes',
    shortcuts: [
      ['Insert menu', '/'],
      ['Link to a note', '[['],
      ['Indent or outdent a list item', 'Tab  ⇧ Tab'],
      ["Today's date in a title", '/d'],
      ['Open a web link while writing', '⌘ click'],
      ['Undo or redo', '⌘ Z  ⇧⌘ Z'],
    ],
  },
  {
    label: 'Canvas and PDF',
    shortcuts: [
      ['Find', '⌘ F'],
      ['Present a PDF', '⇧⌘ F'],
      ['Undo or redo on a canvas', '⌘ Z  ⇧⌘ Z'],
      ['Copy cards', '⌘ C'],
      ['Duplicate cards', '⌘ D'],
      ['Group cards', '⌘ G'],
      ['Preview an image card', 'Space'],
    ],
  },
  {
    label: 'Lab notebook',
    shortcuts: [
      ['Save an entry', '⌘ ↵'],
      ['Previous or next day', '⌘ [  ⌘ ]'],
    ],
  },
];

const OTHER_KEY: Record<GlobalShortcutKey, GlobalShortcutKey> = {
  captureShortcut: 'fileFinderShortcut',
  fileFinderShortcut: 'captureShortcut',
};

/** Click, then press the new combination. Esc or clicking away keeps the old one. */
function ShortcutRecorder({ settingKey, label }: { settingKey: GlobalShortcutKey; label: string }) {
  const accelerator = useSettingsStore((state) => state[settingKey]);
  const registrationError = useGlobalShortcutStatus((state) => state.errors[settingKey]);
  const [isRecording, setIsRecording] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    if (!isRecording) return;
    useGlobalShortcutStatus.setState({ isRecording: true });
    return () => useGlobalShortcutStatus.setState({ isRecording: false });
  }, [isRecording]);

  function stop() {
    setIsRecording(false);
    setHint(null);
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (!isRecording) return;
    // Keeps the press from also running the app's own shortcuts.
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') return stop();
    const press = acceleratorFromKeyPress(event);
    if (!press) return;
    if ('error' in press) return setHint(press.error);
    const other = useSettingsStore.getState()[OTHER_KEY[settingKey]];
    if (formatAccelerator(press.accelerator) === formatAccelerator(other)) return setHint('Already used by the other global shortcut.');
    changeSettings({ [settingKey]: press.accelerator });
    stop();
  }

  return (
    <SettingRow
      label={label}
      description="Click the shortcut, then press the new keys."
      keywords="global shortcut hotkey"
      keys={[settingKey]}
      error={hint ?? (isRecording ? null : registrationError)}
    >
      <button
        type="button"
        aria-label={`Change shortcut for ${label}, now ${formatAccelerator(accelerator)}`}
        onClick={(event) => {
          // WebKit doesn't focus a clicked button, and key presses go to the focused element.
          event.currentTarget.focus();
          setIsRecording(true);
        }}
        onBlur={stop}
        onKeyDown={handleKeyDown}
        className={`min-w-28 border px-2.5 py-1 text-center text-sm transition-colors duration-panel ease-panel focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-[var(--fg-prominent)] ${
          isRecording ? 'border-fg-prominent text-fg-muted' : 'border-border text-fg-prominent hover:border-border-strong'
        }`}
      >
        {isRecording ? 'Press keys…' : formatAccelerator(accelerator)}
      </button>
    </SettingRow>
  );
}

export function ShortcutsSection() {
  return (
    <>
      <SettingGroup label="From any app">
        <ShortcutRecorder settingKey="captureShortcut" label="Capture a sticky note" />
        <ShortcutRecorder settingKey="fileFinderShortcut" label="Find a file" />
      </SettingGroup>
      {SHORTCUT_GROUPS.map((group) => (
        <SettingGroup key={group.label} label={group.label}>
          {group.shortcuts.map(([name, keys]) => (
            <SettingRow key={name} label={name} keywords={`shortcut key ${group.label} ${keys.replace(/ /g, '')}`}>
              <kbd className="whitespace-pre font-sans text-sm text-fg-muted">{keys}</kbd>
            </SettingRow>
          ))}
        </SettingGroup>
      ))}
    </>
  );
}
