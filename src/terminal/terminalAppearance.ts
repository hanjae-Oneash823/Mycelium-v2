import { create } from 'zustand';
import { DEFAULT_FONT_SIZE, FONT_SIZE_OPTIONS } from './terminalPanelConstants';
import { DEFAULT_THEME_ID, isTerminalThemeId } from './terminalThemes';

const FONT_SIZE_STORAGE_KEY = 'auxin.terminalFontSize';
const THEME_STORAGE_KEY = 'auxin.terminalTheme';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Losing this persistence isn't worth surfacing an error over.
  }
}

interface TerminalAppearance {
  fontSize: number;
  themeId: string;
  setFontSize: (fontSize: number) => void;
  setThemeId: (themeId: string) => void;
}

const savedFontSize = read(FONT_SIZE_STORAGE_KEY);
const savedThemeId = read(THEME_STORAGE_KEY);

/** Terminal text size and colors, shared by the terminal's own header, agent terminals and Settings. */
export const useTerminalAppearance = create<TerminalAppearance>((set) => ({
  fontSize: FONT_SIZE_OPTIONS.find((option) => String(option) === savedFontSize) ?? DEFAULT_FONT_SIZE,
  themeId: isTerminalThemeId(savedThemeId) ? savedThemeId : DEFAULT_THEME_ID,
  setFontSize: (fontSize) => {
    write(FONT_SIZE_STORAGE_KEY, String(fontSize));
    set({ fontSize });
  },
  setThemeId: (themeId) => {
    write(THEME_STORAGE_KEY, themeId);
    set({ themeId });
  },
}));

export function resetTerminalAppearance(): void {
  const { setFontSize, setThemeId } = useTerminalAppearance.getState();
  setFontSize(DEFAULT_FONT_SIZE);
  setThemeId(DEFAULT_THEME_ID);
}
