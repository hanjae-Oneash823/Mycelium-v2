import { useGlobalShortcut } from '../app/settings/useGlobalShortcut';
import { showPopupPanel } from '../popup/popupPanel';

/**
 * Fires from anywhere, even when the app isn't focused. Shows the dedicated
 * "capture" popup panel (see popupPanel.ts and CaptureWindow.tsx) rather than
 * the main window: a Raycast-style always-on-top popup, so the main window
 * never has to move or come forward. Rebindable in Settings → Shortcuts.
 */
export function useGlobalCaptureShortcut(): void {
  useGlobalShortcut('captureShortcut', () => showPopupPanel('capture'));
}
