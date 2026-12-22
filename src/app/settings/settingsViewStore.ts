import { Database, Info, Keyboard, Note, Palette, Robot, TerminalWindow, Vault } from '@phosphor-icons/react';
import { create } from 'zustand';

export const SETTINGS_SECTIONS = [
  { id: 'appearance', label: 'Appearance', Icon: Palette },
  { id: 'notes', label: 'Notes', Icon: Note },
  { id: 'agents', label: 'Agents', Icon: Robot },
  { id: 'terminal', label: 'Terminal', Icon: TerminalWindow },
  { id: 'vault', label: 'Vault', Icon: Vault },
  { id: 'data', label: 'Data', Icon: Database },
  { id: 'shortcuts', label: 'Shortcuts', Icon: Keyboard },
  { id: 'about', label: 'About', Icon: Info },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

interface SettingsViewState {
  isOpen: boolean;
  /** Kept while closed, so reopening lands where you left off. */
  section: SettingsSectionId;
  open: (section?: SettingsSectionId) => void;
  toggle: () => void;
  /** Returns whether the page was open. */
  close: () => boolean;
}

/** Whether the Settings page covers the content area. A store because its openers (window chrome,
 *  footer, agents rail) and the page itself share no parent state. */
export const useSettingsView = create<SettingsViewState>((set, get) => ({
  isOpen: false,
  section: 'appearance',
  open: (section) => set({ isOpen: true, section: section ?? get().section }),
  toggle: () => set({ isOpen: !get().isOpen }),
  close: () => {
    const wasOpen = get().isOpen;
    if (wasOpen) set({ isOpen: false });
    return wasOpen;
  },
}));
