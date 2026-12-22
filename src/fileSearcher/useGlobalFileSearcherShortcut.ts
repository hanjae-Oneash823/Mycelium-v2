import { useGlobalShortcut } from '../app/settings/useGlobalShortcut';
import { openFileSearcherWindow } from './openFileSearcherWindow';

/**
 * Registered from the main window (mirrors useGlobalCaptureShortcut.ts), but
 * like that one it shows nothing in it: it opens the separate always-on-top
 * "filesearcher" window, so the overlay floats above whatever app has focus.
 * Rebindable in Settings → Shortcuts.
 */
export function useGlobalFileSearcherShortcut(): void {
  useGlobalShortcut('fileFinderShortcut', openFileSearcherWindow);
}
