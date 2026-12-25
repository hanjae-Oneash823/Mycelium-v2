import { create } from 'zustand';
import { toggledView, viewAfterOpeningFile, type AppView } from './appView';
import { useSettingsView } from './settings/settingsViewStore';

/** The list popup open over the left sidebar's tabs, if any. */
export type SidebarDock = 'pdfs' | 'canvases';

interface ViewState {
  /** The full-area view showing instead of the open tab, or null. */
  view: AppView | null;
  /** Session-only, deliberately: every launch starts in writing mode. */
  isReadingMode: boolean;
  dock: SidebarDock | null;
  /** A hub note shown in the plain Editor instead of HubView. Only applies while that tab is the active one. */
  forceEditPath: string | null;
}

/** What the content area shows. Settings has its own store (settingsViewStore.ts) and covers all of this. */
export const useViewStore = create<ViewState>(() => ({ view: null, isReadingMode: false, dock: null, forceEditPath: null }));

export function toggleView(target: AppView): void {
  const wasCovered = useSettingsView.getState().close();
  useViewStore.setState(({ view }) => ({ view: toggledView(view, target, wasCovered) }));
}

export function leaveView(): void {
  useViewStore.setState({ view: null });
}

/** Leaves the sticky board only; any other view stays. */
export function leaveStickyBoard(): void {
  useViewStore.setState(({ view }) => ({ view: view === 'sticky' ? null : view }));
}

/** Opening a file leaves Settings, and the views it would otherwise stay hidden behind. */
export function leaveViewForFile(): void {
  useSettingsView.getState().close();
  useViewStore.setState(({ view }) => ({ view: viewAfterOpeningFile(view) }));
}

export function setReadingMode(isReadingMode: boolean): void {
  useViewStore.setState({ isReadingMode });
}

export function setDock(dock: SidebarDock | null): void {
  useViewStore.setState({ dock });
}

export function setForceEditPath(forceEditPath: string | null): void {
  useViewStore.setState({ forceEditPath });
}
