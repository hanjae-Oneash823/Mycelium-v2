// Global shortcuts as Tauri accelerator strings ("Cmd+Ctrl+A").

/** In the order macOS shows them. */
const MODIFIERS = [
  { name: 'Ctrl', symbol: '⌃' },
  { name: 'Alt', symbol: '⌥' },
  { name: 'Shift', symbol: '⇧' },
  { name: 'Cmd', symbol: '⌘' },
] as const;

const KEY_PATTERN = /^([A-Z0-9]|F([1-9]|1[0-9])|Space)$/;
/** One modifier alone would take a key like ⌘C away from every other app. */
const MIN_MODIFIERS = 2;

export function isAccelerator(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parts = value.split('+');
  const key = parts[parts.length - 1];
  const modifiers = parts.slice(0, -1);
  return (
    KEY_PATTERN.test(key) &&
    new Set(modifiers).size === modifiers.length &&
    modifiers.length >= MIN_MODIFIERS &&
    modifiers.every((modifier) => MODIFIERS.some(({ name }) => name === modifier))
  );
}

/** "Cmd+Ctrl+A" → "⌃⌘A" */
export function formatAccelerator(accelerator: string): string {
  const parts = accelerator.split('+');
  const symbols = MODIFIERS.filter(({ name }) => parts.includes(name)).map(({ symbol }) => symbol);
  return `${symbols.join('')}${parts[parts.length - 1]}`;
}

type KeyPress = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

/** The shortcut being pressed, null while only modifiers are down, or why it can't be used.
 *  Reads `code`, so it works under a Korean input source too. */
export function acceleratorFromKeyPress(press: KeyPress): { accelerator: string } | { error: string } | null {
  if (/^(Control|Alt|Shift|Meta)(Left|Right)$/.test(press.code)) return null;
  const key = press.code.replace(/^(Key|Digit)(?=.$)/, '');
  if (!KEY_PATTERN.test(key)) return { error: 'Use a letter, digit, F-key or Space.' };
  const held = { Ctrl: press.ctrlKey, Alt: press.altKey, Shift: press.shiftKey, Cmd: press.metaKey };
  const modifiers = MODIFIERS.filter(({ name }) => held[name]).map(({ name }) => name);
  if (modifiers.length < MIN_MODIFIERS) return { error: 'Hold at least two of ⌃ ⌥ ⇧ ⌘.' };
  return { accelerator: [...modifiers, key].join('+') };
}
