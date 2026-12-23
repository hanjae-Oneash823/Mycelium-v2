import { themedInk } from '../design/themedInk.ts';
import { reorderIds } from './tabOrder.ts';

// Saved file tab paths are vault-relative, so this ID cannot collide with one.
export const AGENT_TAB_ID = '/agent';

/** A saved set of open tabs (absolute paths) and which one is
 *  focused. The name doubles as the id — names are unique per vault. */
export interface Workspace {
  name: string;
  tabs: string[];
  active: string;
  /** Tint shown on the workspace's switcher; null = none. */
  color: string | null;
  /** Tabs the user flagged (yellow, with a flag icon); a subset of `tabs`. */
  flagged: string[];
  /** Tabs shown together in one split view, each in pane order. Every id is
   *  in `tabs`, no id is in two splits, and each split has 2–MAX_SPLIT_PANES. */
  splits: string[][];
}

export const MAX_SPLIT_PANES = 4;

/** The colors a workspace can be tinted with — a small fixed set, so the
 *  picker stays a single row of swatches. */
export const WORKSPACE_COLORS = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
] as const;

/** A workspace color mixed into the lifted card background, as an inline
 *  `background` value (undefined = leave the default). */
export function workspaceTint(color: string | null, strength = 'var(--workspace-card-tint)'): string | undefined {
  return color ? `color-mix(in srgb, ${themedInk(color)} ${strength}, var(--color-packet-card-bg))` : undefined;
}

/** Strength of the workspace color in the sidebar background — low, so the
 *  result reads as a muted version of the color (dark mode also shades it with black, see tokens.css). */
const PANEL_TINT_PERCENT = 7;

/** A workspace color pushed most of the way toward the panel grey: the left
 *  sidebar's background (undefined = leave the default). */
export function workspacePanelTint(color: string | null): string | undefined {
  if (!color) return undefined;
  const tint = `color-mix(in oklab, ${color} ${PANEL_TINT_PERCENT}%, var(--color-panel-bg))`;
  return `color-mix(in oklab, black var(--workspace-panel-shade), ${tint})`;
}

/** How far the logo's color is lifted past the workspace color (OKLCH). */
const LOGO_LIGHTNESS_BOOST = 0.12;
const LOGO_CHROMA_SCALE = 1.1;
const LOGO_HOVER_LIGHTNESS_BOOST = 0.25;
const LOGO_HOVER_CHROMA_SCALE = 1.4;

/** A brighter, more saturated workspace color for the brand mark
 *  (undefined = leave the default). */
export function workspaceLogoTint(color: string | null): string | undefined {
  return color
    ? `oklch(from ${color} min(calc(l + ${LOGO_LIGHTNESS_BOOST}), 0.95, var(--ink-lightness-cap)) calc(c * ${LOGO_CHROMA_SCALE}) h)`
    : undefined;
}

/** A brighter, more saturated workspace color for hover — or a bright neutral with no workspace color. */
export function workspaceLogoHover(color: string | null): string {
  return color
    ? `oklch(from ${color} min(calc(l + ${LOGO_HOVER_LIGHTNESS_BOOST}), 0.97, var(--ink-lightness-cap)) calc(c * ${LOGO_HOVER_CHROMA_SCALE}) h)`
    : 'var(--fg-full)';
}

/** The workspace color for accents like the focused tab's tree line —
 *  yellow when the workspace has no color (grey). */
export function workspaceAccent(color: string | null): string {
  return themedInk(color ?? '#eab308');
}

export const DEFAULT_WORKSPACE = 'default';

export function emptyWorkspace(name: string): Workspace {
  return { name, tabs: [], active: AGENT_TAB_ID, color: null, flagged: [], splits: [] };
}

/** Rewrites every tab id (and the focused one) — a moved/renamed note or folder. */
export function remapWorkspace(workspace: Workspace, remap: (id: string) => string): Workspace {
  return {
    ...workspace,
    tabs: workspace.tabs.map(remap),
    active: remap(workspace.active),
    flagged: workspace.flagged.map(remap),
    splits: workspace.splits.map((split) => split.map(remap)),
  };
}

/** Drops every tab `shouldRemove` matches . If the
 *  focused tab goes, focus falls to the nearest surviving tab to its left,
 *  then the first tab, then Agent. */
export function removeFromWorkspace(workspace: Workspace, shouldRemove: (id: string) => boolean): Workspace {
  const tabs = workspace.tabs.filter((id) => !shouldRemove(id));
  if (tabs.length === workspace.tabs.length) return workspace;
  const flagged = workspace.flagged.filter((id) => tabs.includes(id));
  const splits = cleanSplits(workspace.splits, tabs);
  if (workspace.active === AGENT_TAB_ID || tabs.includes(workspace.active)) return { ...workspace, tabs, flagged, splits };

  // A closed pane hands focus to a surviving pane of its own split first.
  const splitSurvivor = splitOf(workspace, workspace.active)?.find((id) => tabs.includes(id));
  const activeIndex = workspace.tabs.indexOf(workspace.active);
  const priorSurvivor = [...tabs].reverse().find((id) => workspace.tabs.indexOf(id) < activeIndex);
  return { ...workspace, tabs, flagged, splits, active: splitSurvivor ?? priorSurvivor ?? tabs[0] ?? AGENT_TAB_ID };
}

/** Restores the split invariants against `tabs`: drops ids that aren't open
 *  (or already claimed by an earlier split), then splits left with one pane. */
export function cleanSplits(splits: string[][], tabs: string[]): string[][] {
  const claimed = new Set<string>();
  return splits
    .map((split) =>
      split.filter((id) => {
        if (id === AGENT_TAB_ID || !tabs.includes(id) || claimed.has(id)) return false;
        claimed.add(id);
        return true;
      }).slice(0, MAX_SPLIT_PANES),
    )
    .filter((split) => split.length > 1);
}

/** The split holding `tabId`, or null when it's a plain tab. */
export function splitOf(workspace: Workspace, tabId: string): string[] | null {
  return workspace.splits.find((split) => split.includes(tabId)) ?? null;
}

/** Drops `draggedId` into `targetId`'s view: joins its split, or pairs the
 *  two into a new one. `draggedId` leaves any split it was in and gets focus.
 *  No-op for Agent, the same tab, or a full split. */
export function joinSplit(workspace: Workspace, draggedId: string, targetId: string): Workspace {
  if (draggedId === targetId || draggedId === AGENT_TAB_ID || targetId === AGENT_TAB_ID) return workspace;
  if (!workspace.tabs.includes(draggedId) || !workspace.tabs.includes(targetId)) return workspace;
  const target = splitOf(workspace, targetId);
  if (target?.includes(draggedId)) return workspace;
  if (target && target.length >= MAX_SPLIT_PANES) return workspace;

  const withoutDragged = workspace.splits.map((split) => split.filter((id) => id !== draggedId));
  const joined = target
    ? withoutDragged.map((split) => (split.includes(targetId) ? [...split, draggedId] : split))
    : [...withoutDragged, [targetId, draggedId]];
  return { ...workspace, splits: cleanSplits(joined, workspace.tabs), active: draggedId };
}

/** Takes one tab out of its split; a split left with one pane dissolves. */
export function leaveSplit(workspace: Workspace, tabId: string): Workspace {
  if (!splitOf(workspace, tabId)) return workspace;
  const splits = workspace.splits.map((split) => split.filter((id) => id !== tabId));
  return { ...workspace, splits: cleanSplits(splits, workspace.tabs) };
}

/** Dissolves the whole split holding `tabId` back into plain tabs. */
export function exitSplit(workspace: Workspace, tabId: string): Workspace {
  if (!splitOf(workspace, tabId)) return workspace;
  return { ...workspace, splits: workspace.splits.filter((split) => !split.includes(tabId)) };
}

/** Moves a pane next to another pane of the same split. */
export function reorderPane(workspace: Workspace, draggedId: string, targetId: string, placeAfter: boolean): Workspace {
  const split = splitOf(workspace, draggedId);
  if (!split?.includes(targetId)) return workspace;
  const reordered = reorderIds(split, draggedId, targetId, placeAfter);
  return { ...workspace, splits: workspace.splits.map((s) => (s === split ? reordered : s)) };
}

/** Adds a tab (and its flag) to `to`, which keeps its own focus. A tab `to`
 *  already has just stays where it is there. */
export function addTabCopy(from: Workspace, to: Workspace, tabId: string): Workspace {
  const isFlagged = from.flagged.includes(tabId);
  return {
    ...to,
    tabs: to.tabs.includes(tabId) ? to.tabs : [...to.tabs, tabId],
    flagged: isFlagged && !to.flagged.includes(tabId) ? [...to.flagged, tabId] : to.flagged,
  };
}

/** Cycles `step` places through the workspaces, wrapping at the ends. */
export function neighborWorkspaceName(names: string[], current: string, step: 1 | -1): string {
  const index = names.indexOf(current);
  return names[(index + step + names.length) % names.length];
}

/** Why `name` can't be used for a new workspace, or null if it's fine. */
export function workspaceNameError(names: string[], name: string): string | null {
  if (!name.trim()) return 'Name required';
  const isTaken = names.some((existing) => existing.toLowerCase() === name.trim().toLowerCase());
  return isTaken ? 'Already exists' : null;
}
