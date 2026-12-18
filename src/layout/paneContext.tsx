import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface PaneContextValue {
  /** Whether this pane is the focused one of its split (always true alone). */
  isFocused: boolean;
  /** The split's shared tool strip; null for a single view. */
  toolbarHost: HTMLElement | null;
}

/** The default is a single view: focused, toolbars render in place. */
const PaneContext = createContext<PaneContextValue>({ isFocused: true, toolbarHost: null });

export const PaneProvider = PaneContext.Provider;

/** False for every pane of a split but the focused one — views use it to keep
 *  window-wide shortcuts and floating toolbars to the pane the user is in. */
export function useIsPaneFocused(): boolean {
  return useContext(PaneContext).isFocused;
}

/** A view's top tool strip. In a split it moves up into the one shared strip
 *  above the panes while its pane is focused, and is hidden otherwise. */
export function PaneToolbar({ children }: { children: ReactNode }) {
  const { isFocused, toolbarHost } = useContext(PaneContext);
  if (!toolbarHost) return <>{children}</>;
  return isFocused ? createPortal(children, toolbarHost) : null;
}

/** `data-drop-id` prefix on each split pane (followed by its tab id), so a
 *  note dragged out of the file tree can be dropped onto a pane. */
export const PANE_DROP_PREFIX = '__pane__:';
export const PANE_DROP_EVENT = 'auxin:pane-drop';

export interface PaneDropDetail {
  /** Vault-relative path of the dropped note. */
  path: string;
  /** Tab id of the pane it was dropped on. */
  paneId: string;
}

export function announcePaneDrop(detail: PaneDropDetail): void {
  window.dispatchEvent(new CustomEvent<PaneDropDetail>(PANE_DROP_EVENT, { detail }));
}
