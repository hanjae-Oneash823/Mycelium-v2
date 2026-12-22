import { useEffect } from 'react';
import { register, unregister } from '@tauri-apps/plugin-global-shortcut';
import { create } from 'zustand';
import { useStableEvent } from '../../ui/useStableEvent';
import { useSettingsStore } from './settingsStore';

export type GlobalShortcutKey = 'captureShortcut' | 'fileFinderShortcut';

interface GlobalShortcutStatus {
  /** Why a shortcut isn't working, usually because another app holds it. */
  errors: Partial<Record<GlobalShortcutKey, string>>;
  /** Settings is listening for a new combination, so the current ones must not fire. */
  isRecording: boolean;
}

export const useGlobalShortcutStatus = create<GlobalShortcutStatus>(() => ({ errors: {}, isRecording: false }));

function setError(key: GlobalShortcutKey, message: string | undefined): void {
  useGlobalShortcutStatus.setState((state) => ({ errors: { ...state.errors, [key]: message } }));
}

/** Registrations run in order: an overlapping unregister and register of one combination could end up unregistered. */
let queue: Promise<void> = Promise.resolve();
function enqueue(task: () => Promise<void>): void {
  queue = queue.then(task).catch((error: unknown) => console.error('Global shortcut failed', error));
}

/** Runs `action` on the user's shortcut from anywhere, even when this app isn't focused. */
export function useGlobalShortcut(key: GlobalShortcutKey, action: () => Promise<void>): void {
  const accelerator = useSettingsStore((state) => state[key]);
  const isRecording = useGlobalShortcutStatus((state) => state.isRecording);
  const run = useStableEvent(action);

  useEffect(() => {
    if (isRecording) return;
    let isRegistered = false;
    enqueue(async () => {
      // A window reload skips the cleanup below, which leaves our own old registration in the way.
      await unregister(accelerator).catch(() => undefined);
      try {
        await register(accelerator, (event) => {
          if (event.state !== 'Pressed') return;
          run().catch((error: unknown) => console.error(`Global shortcut ${accelerator} failed`, error));
        });
        isRegistered = true;
        setError(key, undefined);
      } catch (error: unknown) {
        console.error(`Couldn't register ${accelerator}`, error);
        setError(key, 'Not working: another app may be using this shortcut.');
      }
    });
    return () => {
      enqueue(async () => {
        if (isRegistered) await unregister(accelerator);
      });
    };
  }, [accelerator, isRecording, key, run]);
}
