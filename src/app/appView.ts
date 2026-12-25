/** The full-area views that can cover (or replace) the open tab. At most one is on. */
export type AppView = 'graph' | 'graph2D' | 'sticky' | 'bubble' | 'planner' | 'health' | 'lab';

/** Views that opening a file leaves in place; the file opens in its tab underneath. */
const VIEWS_KEPT_ON_OPEN: ReadonlySet<AppView> = new Set(['graph', 'graph2D', 'sticky']);

/** A view's own button: opens it, or closes it. Hidden under Settings (`wasCovered`),
 *  the view was asked for, not dismissed. */
export function toggledView(current: AppView | null, target: AppView, wasCovered: boolean): AppView | null {
  return wasCovered || current !== target ? target : null;
}

/** The view left showing once a file is opened from a list, link or search result. */
export function viewAfterOpeningFile(current: AppView | null): AppView | null {
  return current !== null && VIEWS_KEPT_ON_OPEN.has(current) ? current : null;
}

/** Views that slide over the open tab, which stays mounted underneath; the rest replace it. */
export function isPageOverlay(view: AppView | null): boolean {
  return view === 'planner' || view === 'health' || view === 'lab';
}
