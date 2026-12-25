import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { CaretRight, FileDoc, FilePdf, FileText, FilePlus, Flag, FolderPlus, Plus, Stack, SquaresFour, X, type Icon } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { getDb } from '../db/client';
import { getCollapsedTabGroups, setCollapsedTabGroups } from '../db/queries/folderState';
import type { NoteSummary } from '../db/queries/notes';
import { toRelativePath } from '../vault/syncEngine';
import { announceCanvasDrag, announceCanvasDrop, isOverCanvas, type CanvasDropDetail } from '../canvas/canvasDrop';
import { uniqueFolderName } from '../vault/folderEngine';
import { usePanelLayoutStore } from './panelLayoutStore';
import { buildTabGroupTree, groupNotesByFolder, type TabGroupNode } from './tabGroups';
import { agentMenuItem } from '../terminal/terminalAgent';
import { agentTargetFromPath } from '../terminal/terminalAgentPrompt';
import { ContextMenu, type ContextMenuItem } from '../ui/ContextMenu';
import { Pill } from '../ui/Pill';
import { useStableEvent } from '../ui/useStableEvent';
import { PacketIconButton } from './SidebarPacket';
import { animateTabClose, animateTabsEnter } from './tabCloseAnimation';
import { followTreeLines, syncTreeLines } from './tabTreeLines';
import { reorderIds } from './tabOrder';
import { trackGlow } from './trackGlow';
import { TAB_THUMBNAIL_EXIT_MS, TabThumbnail } from './TabThumbnail';
import { SPLIT_PARENT_PATH, SplitTabRow } from './SplitTabRow';
import { JOIN_TARGET_CLASS, TabDragGhost, type TabDragIntent } from './TabDragGhost';
import { MAX_SPLIT_PANES } from './workspaces';

export type TabKind = 'note' | 'hub' | 'canvas' | 'document' | 'pdf';

export interface TabItem {
  id: string;
  label: string;
  kind: TabKind;
  closable: boolean;
  /** Raw vault-relative directory ("A/B", "" at the root) — what TabBar groups tabs by. */
  folderPath?: string | null;
  /** Flagged by the user — shown yellow with a flag icon. */
  isFlagged?: boolean;
}

export const TAB_ICONS: Record<TabKind, Icon> = {
  note: FileText,
  hub: SquaresFour,
  canvas: Stack,
  document: FileDoc,
  pdf: FilePdf,
};

/** A note's file-kind icon for the "N more in this folder" menu, matching its tab's. */
function noteMenuIcon(note: NoteSummary) {
  const kind: TabKind = note.isPdf ? 'pdf' : note.isCanvas ? 'canvas' : note.isDocument ? 'document' : note.isHub ? 'hub' : 'note';
  const KindIcon = TAB_ICONS[kind];
  return <KindIcon size={ICON_SIZE.sm} className={`shrink-0 ${kind === 'pdf' ? 'text-accent-link-broken' : ''}`} />;
}

/** Inactive PDF tabs get a dull-red tint (same idea as the flagged tabs' yellow one). */
export const PDF_TAB_BG_CLASS = 'bg-[color-mix(in_srgb,var(--accent-link-broken)_15%,transparent)]';

/** Titles wrap to at most two lines, then end in an ellipsis; a short title
 *  just takes one line (line-clamp only kicks in on overflow). The 1.25
 *  line-height sets the title rhythm; the icon/close button centre on the row. */
const TITLE_MAX_LINES = 2;
export const TITLE_CLAMP_STYLE = {
  fontSize: 'var(--font-size-sm)',
  lineHeight: 1.25,
  display: '-webkit-box',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: TITLE_MAX_LINES,
  overflow: 'hidden',
} as const;

interface TabBarProps {
  tabs: TabItem[];
  activeTabId: string;
  /** Which vault's collapsed-tab-group state to load/persist — tabs are
   *  grouped into per-folder sections (see tabGroups.ts), each collapsible
   *  and independently persisted from FolderTree's own collapsed folders. */
  vaultRoot: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  /** Right-click menu actions for a tab. */
  onToggleFlag: (id: string) => void;
  /** Renames the note/canvas/PDF behind a tab; `id` is the tab's absolute path. */
  onRenameTab: (id: string, newTitle: string) => void;
  onMoveToWorkspace: (id: string, workspaceName: string) => void;
  /** Adds the tab to another workspace while leaving it in this one. */
  onDuplicateToWorkspace: (id: string, workspaceName: string) => void;
  /** `id` is the tab's absolute file path. */
  onRevealInFinder: (id: string) => void;
  /** Opens the folder holding the tab's file in the right panel's file browser. */
  onOpenInFileBrowser: (id: string) => void;
  /** Workspaces a tab can be moved to (every one but the current). */
  /** Workspaces a tab can be sent to: key and the name to show. */
  otherWorkspaces: { key: string; label: string }[];
  /** Reorders tabs by dragging — moves `draggedId` next to `targetId`,
   *  after it when `placeAfter` is true. Scoped to siblings within the same
   *  folder group (see resolveHoverTarget) — dragging into a different
   *  group would mean moving the underlying file, which is out of scope
   *  here. Omitted where drag-to-reorder isn't wired up. */
  onReorder?: (draggedId: string, targetId: string, placeAfter: boolean) => void;
  /** The workspace's split views (tab ids in pane order); each renders as
   *  one row above the folder groups. */
  splits: string[][];
  /** Drops `draggedId` into `targetId`'s view — released on a split row or
   *  the middle of another tab card. */
  onJoin: (draggedId: string, targetId: string) => void;
  /** Takes one tab out of its split — dragged off its split row, or the menu. */
  onLeaveSplit: (tabId: string) => void;
  /** Dissolves the whole split holding the tab. */
  onExitSplit: (tabId: string) => void;
  /** Folder-group header actions — `onNewNote`/`onNewCanvas` receive that
   *  group's relative path ("" for the vault root, though the root bucket
   *  renders no header). `onNewSubfolder` differs: TabBar picks the new
   *  folder's full collision-free path itself (see `handleNewSubfolder`,
   *  same as FolderTree.tsx's own `handleNewFolderHere`) and hands that
   *  over already-built, so this just creates it at that exact path. */
  onNewNote: (folderPath: string) => void;
  onNewCanvas: (folderPath: string) => void;
  onNewDocument: (folderPath: string) => void;
  onImportPdf: (folderPath: string) => void;
  onNewSubfolder: (relativePath: string) => void;
  /** Commits the inline rename box a new subfolder drops into (see
   *  `pendingNewFolder`) — same handler FolderTree.tsx's own folder rename
   *  uses. */
  onRenameFolder: (folderPath: string, newName: string) => void;
  /** Every folder path in the vault — needed to pick a collision-free name
   *  for a new subfolder (`uniqueFolderName`), the same way FolderTree.tsx
   *  already does for its own "new folder here". */
  folderPaths: string[];
  /** Every note in the vault, open or not — used to offer the other notes
   *  sharing a folder with an already-open tab (see `groupNotesByFolder`). */
  allNotes: NoteSummary[];
  /** Opens a note (vault-relative path) as a new tab — wired to the "N more
   *  in this folder" list below each group's own tabs. */
  onOpenNote: (relativePath: string) => void;
  /** Current workspace key: a switch swaps the whole list, so tabs shared by both don't slide as a reorder. */
  workspace: string;
  className?: string;
}

/** Same indent step as FolderTree.tsx's own nested-folder rendering. */
const GROUP_INDENT_PX = 14;

/** "N more in this folder" hover grace periods — same open delay as
 *  HoverTooltip.tsx's TOOLTIP_DELAY_MS. The close delay is longer than a
 *  plain tooltip's needs to be: it has to cover the pointer's travel time
 *  from the trigger down to the popup itself. */
const MORE_NOTES_OPEN_DELAY_MS = 150;
const MORE_NOTES_CLOSE_DELAY_MS = 250;

/** Pixels of pointer movement before a mousedown counts as a drag rather
 *  than a click. Below this, releasing still selects the tab as normal. */
const DRAG_THRESHOLD_PX = 4;

/** Share of a tab card's height, from each edge, that still reorders; a drop
 *  on the band between them joins that tab into a split view instead. */
const JOIN_BAND_EDGE = 0.25;
/** Gap between the pointer and the drag card's top-left corner. */
const GHOST_OFFSET_PX = 12;

/** How long the FLIP slide takes when a tab's position changes because
 *  another tab is being dragged past it, and the curve it eases along —
 *  reusing the app's own `--ease-panel` token (the same curve the tab's
 *  hover/active color transition already uses) instead of a generic linear
 *  `ease`, so the slide reads as part of the same motion language. */
const REORDER_ANIMATION_MS = 220;
const REORDER_ANIMATION_EASE = 'var(--ease-panel)';

/** Marks the document while the window is unfocused so the idle glow drift
 *  (`.tab-glow::after`, global.css) can pause instead of animating unseen. */
function useWindowBlurFlag(): void {
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      if (document.hasFocus()) root.removeAttribute('data-window-blurred');
      else root.setAttribute('data-window-blurred', '');
    };
    sync();
    window.addEventListener('focus', sync);
    window.addEventListener('blur', sync);
    return () => {
      window.removeEventListener('focus', sync);
      window.removeEventListener('blur', sync);
      root.removeAttribute('data-window-blurred');
    };
  }, []);
}

/** Runs what the tab list does when the left panel shows or hides, in a component of its own so a panel toggle
 *  doesn't re-render every tab.
 *
 *  WKWebView (Tauri's macOS webview) sometimes leaves a tab card's title
 *  unpainted — box laid out at the right size, but the `-webkit-line-clamp`
 *  text (TITLE_CLAMP_STYLE) inside never redraws — after this sidebar goes
 *  from hidden back to visible. Hovering a card fixes it immediately
 *  (its own `:hover` style recalculation forces WebKit to repaint that
 *  specific row), which is the clue this needs a per-row nudge, not a
 *  reflow on some distant ancestor: once the show animation settles, this
 *  forces the same kind of repaint hover would, directly on every row. */
function SidebarToggleEffects({ containerRef, onHide }: { containerRef: RefObject<HTMLDivElement | null>; onHide: () => void }) {
  const isLeftSidebarOpen = usePanelLayoutStore((state) => state.isLeftSidebarOpen);
  const isSidebarToggling = usePanelLayoutStore((state) => state.isToggling);
  const isLeftPeeking = usePanelLayoutStore((state) => state.isLeftPeeking);
  const hide = useStableEvent(onHide);
  useEffect(() => {
    if (isSidebarToggling || (!isLeftSidebarOpen && !isLeftPeeking)) hide();
  }, [isSidebarToggling, isLeftSidebarOpen, isLeftPeeking, hide]);
  useEffect(() => {
    if (!isLeftSidebarOpen || isSidebarToggling) return;
    const rows = containerRef.current?.querySelectorAll<HTMLElement>('[data-tab-id]');
    if (!rows) return;
    for (const row of rows) {
      row.style.display = 'none';
      void row.offsetHeight;
      row.style.display = '';
    }
  }, [isLeftSidebarOpen, isSidebarToggling, containerRef]);
  return null;
}

interface DragState {
  id: string;
  startX: number;
  startY: number;
  moved: boolean;
}

interface HoverTarget {
  id: string;
  placeAfter: boolean;
}

/** Where each tab card is painted right now. */
function measureTabs(container: HTMLElement, selector = '[data-tab-id]'): Map<string, DOMRect> {
  return new Map(Array.from(container.querySelectorAll<HTMLElement>(selector), (el) => [el.dataset.tabId ?? '', el.getBoundingClientRect()]));
}

/** True while a reorder slide is running, when painted positions include its transform. */
function isSliding(container: HTMLElement): boolean {
  return container.getAnimations({ subtree: true }).some((animation) =>
    animation instanceof CSSTransition && animation.transitionProperty === 'transform' &&
    ((animation.effect as KeyframeEffect).target as HTMLElement | null)?.dataset.tabId !== undefined);
}

function sameTarget(a: HoverTarget | null, b: HoverTarget | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id && a.placeAfter === b.placeAfter;
}

/** Vertical tab list for the left sidebar (Arc-style): one row per open tab. The list has no chrome of its own — the
 *  sidebar packet around it provides the card.
 *
 *  Reordering is done with manual pointer tracking rather than the native
 *  HTML5 Drag and Drop API — `dragstart`/`drop` don't fire reliably for
 *  internal element reordering inside Tauri's macOS WKWebView. The drop
 *  target is resolved from tab geometry (each candidate's bounding rect)
 *  rather than `elementFromPoint`, so dragging past the last tab into the
 *  empty space below it still resolves to "after the last tab" instead of
 *  hitting nothing.
 *
 *  While dragging, tabs render in their live preview order (via
 *  `reorderIds`, the same helper `App.tsx` uses to commit the drop) so the
 *  rest of the list visibly slides out of the way in real time. The slide
 *  itself is a manual FLIP: `useLayoutEffect` compares each tab's position
 *  before/after the preview order changes and animates the delta away with
 *  a transform, since a plain array reorder alone just snaps elements to
 *  their new position with no transition. */
export const TabBar = memo(function TabBar({
  tabs,
  activeTabId,
  vaultRoot,
  onSelect,
  onClose,
  onToggleFlag,
  onRenameTab,
  onMoveToWorkspace,
  onDuplicateToWorkspace,
  onRevealInFinder,
  onOpenInFileBrowser,
  otherWorkspaces,
  onReorder,
  splits,
  onJoin,
  onLeaveSplit,
  onExitSplit,
  onNewNote,
  onNewCanvas,
  onNewDocument,
  onImportPdf,
  onNewSubfolder,
  onRenameFolder,
  folderPaths,
  allNotes,
  onOpenNote,
  workspace,
  className,
}: TabBarProps) {
  useWindowBlurFlag();
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null);
  const [joinTargetId, setJoinTargetId] = useState<string | null>(null);
  const joinTargetRef = useRef<string | null>(null);
  const [dragIntent, setDragIntent] = useState<TabDragIntent | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [thumbnail, setThumbnail] = useState<{ id: string; anchor: DOMRect; sidebar: DOMRect; isOpen: boolean } | null>(null);

  function dismissThumbnail() {
    setThumbnail(null);
  }

  function fadeThumbnail() {
    setThumbnail((current) => current?.isOpen ? { ...current, isOpen: false } : current);
  }

  useEffect(() => {
    if (thumbnail?.isOpen !== false) return;
    const timer = window.setTimeout(() => {
      setThumbnail((current) => current?.isOpen === false ? null : current);
    }, TAB_THUMBNAIL_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [thumbnail?.isOpen]);

  function showThumbnail(id: string, row: HTMLElement) {
    const sidebar = row.closest('aside') ?? containerRef.current;
    if (sidebar) setThumbnail({ id, isOpen: true, anchor: row.getBoundingClientRect(), sidebar: sidebar.getBoundingClientRect() });
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismissThumbnail();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', dismissThumbnail);
    window.addEventListener('resize', dismissThumbnail);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', dismissThumbnail);
      window.removeEventListener('resize', dismissThumbnail);
    };
  }, []);

  // The close animation delays `onClose` by ~0.3s. Calling it through a ref
  // means it runs with the *latest* handler — App's closeTab builds the next
  // tab list from state, so a handler captured at click time would resurrect
  // any tab closed (or opened) in between.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const dragState = useRef<DragState | null>(null);
  const hoverTargetRef = useRef<HoverTarget | null>(null);
  const suppressClickRef = useRef(false);
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const prevOrderKeyRef = useRef<string | null>(null);
  const prevWorkspaceRef = useRef(workspace);

  // Same load-then-save pattern as FolderTree.tsx's collapsed-folder state
  // (:189-207) — a separate persisted key (collapsed_tab_groups), since this
  // is the open-tabs working-set view, not the vault-wide folder browser.
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(new Set());
  const loadedForVaultRootRef = useRef<string | null>(null);

  useEffect(() => {
    loadedForVaultRootRef.current = null;
    let cancelled = false;
    void (async () => {
      const db = await getDb(vaultRoot);
      const paths = await getCollapsedTabGroups(db);
      if (cancelled) return;
      setCollapsedPaths(new Set(paths));
      loadedForVaultRootRef.current = vaultRoot;
    })();
    return () => {
      cancelled = true;
    };
  }, [vaultRoot]);

  useEffect(() => {
    if (loadedForVaultRootRef.current !== vaultRoot) return;
    void getDb(vaultRoot).then((db) => setCollapsedTabGroups(db, [...collapsedPaths]));
  }, [vaultRoot, collapsedPaths]);

  function toggleCollapsed(path: string) {
    dismissThumbnail();
    setCollapsedPaths((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  // A new subfolder drops straight into an inline rename box — same
  // "create then let the user retype the name" flow FolderTree.tsx's own
  // handleNewFolderHere gives. Unlike FolderTree, a brand-new empty
  // subfolder has no open tabs, so buildTabGroupTree would never give it a
  // row of its own to attach a rename box to — this renders a synthetic one
  // instead (see the `pendingNewFolder` check in renderGroupChildren), gone
  // as soon as it's committed or cancelled since the folder still won't
  // have a real row afterward.
  const [pendingNewFolder, setPendingNewFolder] = useState<{ parentPath: string; path: string; value: string } | null>(
    null,
  );

  function handleNewSubfolder(parentPath: string) {
    const name = uniqueFolderName(folderPaths, parentPath);
    const path = parentPath ? `${parentPath}/${name}` : name;
    onNewSubfolder(path);
    setPendingNewFolder({ parentPath, path, value: name });
  }

  function commitPendingNewFolder() {
    if (!pendingNewFolder) return;
    const { path, value } = pendingNewFolder;
    const name = value.trim();
    setPendingNewFolder(null);
    if (!name || name === path.split('/').pop()) return;
    onRenameFolder(path, name);
  }

  // "N more in this folder" popup — at most one open at a time, anchored
  // just under whichever trigger it opened from. Hover-driven rather than
  // click-driven, so it needs its own open/close grace timers (same idea as
  // HoverTooltip.tsx's TOOLTIP_DELAY_MS): opening waits a beat so passing
  // over the trigger doesn't flash it, and closing waits a beat so crossing
  // the gap from the trigger down onto the popup itself — a separate,
  // fixed-position element the pointer briefly leaves both of — doesn't
  // dismiss it before the pointer arrives. Ephemeral state (not persisted
  // like collapsedPaths above), since it's just a browsing aid, not
  // workspace structure.
  const [tabMenu, setTabMenu] = useState<{ tab: TabItem; x: number; y: number } | null>(null);
  const [renamingTab, setRenamingTab] = useState<{ id: string; value: string } | null>(null);
  const [moreNotesPopup, setMoreNotesPopup] = useState<{ folderPath: string; x: number; y: number } | null>(null);
  const moreNotesOpenTimerRef = useRef<number | null>(null);
  const moreNotesCloseTimerRef = useRef<number | null>(null);

  function clearMoreNotesOpenTimer() {
    if (moreNotesOpenTimerRef.current === null) return;
    window.clearTimeout(moreNotesOpenTimerRef.current);
    moreNotesOpenTimerRef.current = null;
  }

  function clearMoreNotesCloseTimer() {
    if (moreNotesCloseTimerRef.current === null) return;
    window.clearTimeout(moreNotesCloseTimerRef.current);
    moreNotesCloseTimerRef.current = null;
  }

  function scheduleMoreNotesClose() {
    clearMoreNotesCloseTimer();
    moreNotesCloseTimerRef.current = window.setTimeout(() => setMoreNotesPopup(null), MORE_NOTES_CLOSE_DELAY_MS);
  }

  useEffect(
    () => () => {
      clearMoreNotesOpenTimer();
      clearMoreNotesCloseTimer();
    },
    [],
  );

  const notesByFolder = useMemo(() => groupNotesByFolder(allNotes), [allNotes]);
  const openNotePaths = useMemo(
    () => new Set(tabs.map((tab) => toRelativePath(vaultRoot, tab.id))),
    [tabs, vaultRoot],
  );

  /** Direct subfolders of `folderPath`, alphabetical. */
  function childFolders(folderPath: string): string[] {
    const prefix = `${folderPath}/`;
    return folderPaths
      .filter((path) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
      .sort((a, b) => a.localeCompare(b));
  }

  /** Notes in `folderPath` and everything nested inside it. */
  function countNotesUnder(folderPath: string): number {
    const prefix = `${folderPath}/`;
    let count = 0;
    for (const [path, notes] of notesByFolder) {
      if (path === folderPath || path.startsWith(prefix)) count += notes.length;
    }
    return count;
  }

  /** What the "N more in this folder" row counts: the folder's notes that
   *  aren't open as tabs, plus its direct subfolders. */
  function countMoreItems(folderPath: string): number {
    const closedNotes = (notesByFolder.get(folderPath) ?? []).filter((note) => !openNotePaths.has(note.path));
    return closedNotes.length + childFolders(folderPath).length;
  }

  /** The popup's tree for a folder: subfolders first (each a submenu of its
   *  own contents, recursively, with a note-count badge), then its notes.
   *  The top level lists only notes that aren't already open as tabs — the
   *  point of "N more" — while a subfolder's flyout lists every note in it,
   *  since it's a browser for that folder rather than a remainder. */
  function buildFolderMenuItems(folderPath: string, onlyClosedNotes: boolean): ContextMenuItem[] {
    const subfolders: ContextMenuItem[] = childFolders(folderPath).map((path) => ({
      label: path.slice(path.lastIndexOf('/') + 1),
      badge: countNotesUnder(path),
      submenu: buildFolderMenuItems(path, false),
    }));
    const notes: ContextMenuItem[] = (notesByFolder.get(folderPath) ?? [])
      .filter((note) => !onlyClosedNotes || !openNotePaths.has(note.path))
      .map((note) => ({ label: note.title, icon: noteMenuIcon(note), onSelect: () => onOpenNote(note.path) }));
    const items = [...subfolders, ...notes];
    return items.length > 0 || onlyClosedNotes ? items : [{ label: 'empty', disabled: true }];
  }

  const displayTabs =
    draggedId && hoverTarget
      ? reorderIds(
          tabs.map((tab) => tab.id),
          draggedId,
          hoverTarget.id,
          hoverTarget.placeAfter,
        )
          .map((id) => tabs.find((tab) => tab.id === id))
          .filter((tab): tab is TabItem => tab !== undefined)
      : tabs;

  const splitTabIds = new Set(splits.flat());
  const orderKey = [...displayTabs.map((tab) => tab.id), ...splits.map((split) => split.join('|'))].join('\n');
  const groupTree = buildTabGroupTree(displayTabs.filter((tab) => !splitTabIds.has(tab.id)));

  // Read during render, before React moves anything: where the tabs sit just before the order changes. Mid-slide
  // the painted positions are in motion, so the resting ones recorded by the last change stand.
  // A workspace switch isn't a reorder: WorkspacePan moves the whole list.
  const isOrderChange = prevOrderKeyRef.current !== orderKey && prevWorkspaceRef.current === workspace;
  if (isOrderChange && containerRef.current && !isSliding(containerRef.current)) {
    prevRectsRef.current = measureTabs(containerRef.current);
  }

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const isReorder = prevOrderKeyRef.current !== orderKey && prevWorkspaceRef.current === workspace;
    prevOrderKeyRef.current = orderKey;
    prevWorkspaceRef.current = workspace;
    if (!isReorder) return;
    const elements = Array.from(container.querySelectorAll<HTMLElement>('[data-tab-id]'));

    // `getBoundingClientRect()` reports the element's current *painted*
    // box, transform included — so if a previous slide is still mid-flight
    // when a new reorder comes in, measuring now would capture an
    // interpolated, still-moving position instead of the resting layout
    // position. Cancelling any in-flight transform/transition first and
    // forcing a reflow guarantees every measurement below is the true,
    // untransformed layout position, which is what the FLIP diff needs to
    // stay correct across back-to-back reorders during a fast drag.
    const prevRects = prevRectsRef.current;

    // Tabs that just appeared start their enter animation before anything
    // is measured: its first frame is zero height, so the tabs below glide
    // down as it grows instead of being FLIPped down on top of that.
    const isNewTab = (el: HTMLElement) => !prevRects.has(el.dataset.tabId ?? '');
    const newCards = prevRects.size > 0 ? elements.filter(isNewTab) : [];
    if (newCards.length < elements.length) animateTabsEnter(newCards, isNewTab);

    for (const el of elements) {
      el.style.transition = 'none';
      el.style.transform = 'none';
    }
    void container.offsetWidth;
    const nextRects = measureTabs(container);

    // Invert: jump each moved tab back to where it visually was, still with
    // transitions off, then force one more reflow so that jump actually
    // applies before we animate away from it.
    for (const el of elements) {
      const id = el.dataset.tabId;
      if (!id) continue;
      const prevRect = prevRects.get(id);
      const nextRect = nextRects.get(id);
      if (!prevRect || !nextRect) continue;
      const dy = prevRect.top - nextRect.top;
      if (dy !== 0) el.style.transform = `translateY(${dy}px)`;
    }
    void container.offsetWidth;

    // Play: transition every moved tab back to its resting position. The
    // inline `transition` is cleared once the slide finishes so it doesn't
    // linger and shadow the tab's own `transition-colors` class afterward.
    for (const el of elements) {
      const id = el.dataset.tabId;
      if (!id) continue;
      const prevRect = prevRects.get(id);
      const nextRect = nextRects.get(id);
      if (!prevRect || !nextRect || prevRect.top === nextRect.top) continue;

      el.style.transition = `transform ${REORDER_ANIMATION_MS}ms ${REORDER_ANIMATION_EASE}`;
      el.style.transform = '';
      const clearTransition = (event: TransitionEvent) => {
        if (event.propertyName !== 'transform') return;
        el.style.transition = '';
        el.removeEventListener('transitionend', clearTransition);
      };
      el.addEventListener('transitionend', clearTransition);
    }

    prevRectsRef.current = nextRects;
  }, [orderKey, workspace]);

  // Tree guide lines end at their last tick: re-measured after a render that can move a row or change the focused
  // tab (following any animation it started), and when a row or the list resizes, since titles can rewrap.
  const renamingTabId = renamingTab?.id;
  const newFolderParent = pendingNewFolder?.parentPath;
  useLayoutEffect(() => {
    if (containerRef.current) followTreeLines(containerRef.current);
  }, [tabs, orderKey, workspace, activeTabId, collapsedPaths, allNotes, folderPaths, renamingTabId, newFolderParent]);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(() => syncTreeLines(container));
    observer.observe(container);
    for (const child of container.children) observer.observe(child);
    return () => observer.disconnect();
  }, [orderKey, workspace, collapsedPaths]);

  function resolveHoverTarget(pointerY: number, draggedTabId: string, draggedParentPath: string): HoverTarget | null {
    const container = containerRef.current;
    if (!container) return null;

    // Scoped to the dragged tab's own folder group (same parentPath) — a
    // tab dragged near a different group's rows still only ever resolves to
    // a position within its own group, since those rows are filtered out as
    // candidates entirely. Moving a tab into a different group would mean
    // moving the underlying file, which this doesn't attempt.
    const candidates = Array.from(container.querySelectorAll<HTMLElement>('[data-tab-id]')).filter(
      (el) =>
        el.dataset.tabId !== draggedTabId &&
        el.dataset.parentPath === draggedParentPath,
    );
    if (candidates.length === 0) return null;

    // A single consistent midpoint test, top to bottom: the first candidate
    // the pointer hasn't reached the middle of yet is the target ("before"
    // it). This must be the only test — an unconditional edge check running
    // alongside it clobbers the midpoint result on later iterations, making
    // drags in one direction need an extra row of travel to register.
    for (const el of candidates) {
      const id = el.dataset.tabId;
      if (!id) continue;
      const rect = el.getBoundingClientRect();
      if (pointerY < rect.top + rect.height / 2) {
        return { id, placeAfter: false };
      }
    }

    const lastId = candidates[candidates.length - 1].dataset.tabId;
    return lastId ? { id: lastId, placeAfter: true } : null;
  }

  /** The tab the dragged one would join if released here: any segment of a
   *  split row with room, or the middle band of a plain tab card (its outer
   *  bands keep reordering). */
  function resolveJoinTarget(clientX: number, clientY: number, draggedTabId: string): string | null {
    const card = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-tab-id]');
    const id = card?.dataset.tabId;
    if (!card || !id || id === draggedTabId || !containerRef.current?.contains(card)) return null;
    const split = splits.find((candidate) => candidate.includes(id));
    if (split) return split.includes(draggedTabId) || split.length >= MAX_SPLIT_PANES ? null : id;
    const rect = card.getBoundingClientRect();
    const offset = (clientY - rect.top) / rect.height;
    return offset > JOIN_BAND_EDGE && offset < 1 - JOIN_BAND_EDGE ? id : null;
  }

  function setJoinTarget(id: string | null) {
    if (joinTargetRef.current === id) return;
    joinTargetRef.current = id;
    setJoinTargetId(id);
  }

  /** True when the pointer is on the split row that holds `tabId`. */
  function isOverOwnSplitRow(clientX: number, clientY: number, tabId: string): boolean {
    const row = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-split-row]');
    return row?.querySelector(`[data-tab-id="${CSS.escape(tabId)}"]`) != null;
  }

  /** The tab, if it is a note, hub or PDF — the kinds that can become canvas cards. */
  function droppableTab(tabId: string): TabItem | null {
    const tab = tabs.find((t) => t.id === tabId);
    return tab && (tab.kind === 'note' || tab.kind === 'hub' || tab.kind === 'pdf') ? tab : null;
  }

  function canvasDetail(tab: TabItem, event: MouseEvent): CanvasDropDetail {
    return {
      path: toRelativePath(vaultRoot, tab.id),
      isPdf: tab.kind === 'pdf',
      isCanvas: false,
      clientX: event.clientX,
      clientY: event.clientY,
    };
  }

  function handleMouseDown(tabId: string, parentPath: string, event: React.MouseEvent) {
    if (event.button !== 0) return;
    dragState.current = { id: tabId, startX: event.clientX, startY: event.clientY, moved: false };
    const draggedParentPath = parentPath;
    const isSplitMember = parentPath === SPLIT_PARENT_PATH;

    function handleMouseMove(moveEvent: MouseEvent) {
      const state = dragState.current;
      if (!state) return;

      const dx = moveEvent.clientX - state.startX;
      const dy = moveEvent.clientY - state.startY;
      if (!state.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        state.moved = true;
        setDraggedId(state.id);
        // The FLIP transform below still counts toward this container's
        // scrollable overflow area even though it doesn't change layout, so
        // a reorder mid-drag can otherwise pop a scrollbar and shove the
        // scroll position, making tabs appear to vanish. Scrolling isn't
        // needed mid-drag anyway, so just suspend it for the duration.
        if (containerRef.current) containerRef.current.style.overflowY = 'hidden';
      }
      if (!state.moved) return;

      // Over the canvas the tab is on its way to becoming a card: show that
      // preview there, and stop the list rearranging itself underneath.
      const droppable = droppableTab(state.id);
      const isOverBoard = droppable !== null && isOverCanvas(moveEvent.clientX, moveEvent.clientY);
      announceCanvasDrag(isOverBoard ? canvasDetail(droppable, moveEvent) : null);
      // Over the canvas its own card preview stands in for the drag card.
      const ghost = ghostRef.current;
      if (ghost) {
        ghost.style.display = isOverBoard ? 'none' : '';
        ghost.style.left = `${moveEvent.clientX + GHOST_OFFSET_PX}px`;
        ghost.style.top = `${moveEvent.clientY + GHOST_OFFSET_PX}px`;
      }
      if (isOverBoard) {
        hoverTargetRef.current = null;
        setHoverTarget(null);
        setJoinTarget(null);
        setDragIntent(null);
        return;
      }

      // On a join band the reorder preview holds still, so the list doesn't
      // shift out from under the pointer while it's aiming at a tab.
      const joinTarget = resolveJoinTarget(moveEvent.clientX, moveEvent.clientY, state.id);
      setJoinTarget(joinTarget);
      const isSeparating = !joinTarget && isSplitMember && !isOverOwnSplitRow(moveEvent.clientX, moveEvent.clientY, state.id);
      setDragIntent(
        joinTarget ? (splits.some((split) => split.includes(joinTarget)) ? 'add' : 'combine') : isSeparating ? 'separate' : null,
      );
      // A split's own tabs never reorder the folder list; they only join or leave.
      if (joinTarget || isSplitMember) return;

      const nextTarget = resolveHoverTarget(moveEvent.clientY, state.id, draggedParentPath);
      if (sameTarget(hoverTargetRef.current, nextTarget)) return;
      hoverTargetRef.current = nextTarget;
      setHoverTarget(nextTarget);
    }

    function handleMouseUp(upEvent: MouseEvent) {
      announceCanvasDrag(null);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);

      const state = dragState.current;
      const target = hoverTargetRef.current;
      const joinTarget = joinTargetRef.current;
      dragState.current = null;
      hoverTargetRef.current = null;
      setDraggedId(null);
      setHoverTarget(null);
      setJoinTarget(null);
      setDragIntent(null);
      if (containerRef.current) containerRef.current.style.overflowY = '';

      if (state?.moved) {
        suppressClickRef.current = true;
        const droppable = droppableTab(state.id);
        if (droppable && isOverCanvas(upEvent.clientX, upEvent.clientY)) {
          // Released over the canvas: drop the tab's note/PDF there as a card
          // (CanvasView listens) instead of reordering the list.
          announceCanvasDrop(canvasDetail(droppable, upEvent));
        } else if (joinTarget) {
          onJoin(state.id, joinTarget);
        } else if (isSplitMember) {
          // Dragged off its split row: it goes back to being a plain tab.
          if (!isOverOwnSplitRow(upEvent.clientX, upEvent.clientY, state.id)) onLeaveSplit(state.id);
        } else if (target && target.id !== state.id) {
          onReorder?.(state.id, target.id, target.placeAfter);
        }
      }
    }

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  }

  /** Re-baselines the reorder FLIP (the `useLayoutEffect` above) to where the
   *  tabs are painted right now. The close animation (tabCloseAnimation.ts)
   *  has already moved every tab below the closed one to its final position
   *  through real layout changes; if a slide is running the FLIP would use its
   *  recorded positions, read the removal as a huge move, snap those tabs back
   *  down and slide them up a second time. */
  function syncReorderBaseline() {
    if (containerRef.current) prevRectsRef.current = measureTabs(containerRef.current, '[data-tab-id]:not([data-closing])');
  }

  function commitTabRename() {
    if (!renamingTab) return;
    const { id, value } = renamingTab;
    setRenamingTab(null);
    onRenameTab(id, value);
  }

  function handleClick(tabId: string) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onSelect(tabId);
  }

  function renderTab(tab: TabItem, parentPath: string) {
    const isActive = tab.id === activeTabId;
    const TabIcon = TAB_ICONS[tab.kind];
    return (
      <div
        key={tab.id}
        data-tab-id={tab.id}
        data-active={isActive || undefined}
        data-parent-path={parentPath}
        onMouseEnter={(event) => {
          if (!event.buttons && !tabMenu && !renamingTab && !draggedId) showThumbnail(tab.id, event.currentTarget);
        }}
        onMouseLeave={fadeThumbnail}
        onMouseDown={(event) => {
          dismissThumbnail();
          handleMouseDown(tab.id, parentPath, event);
        }}
        onClick={() => handleClick(tab.id)}
        onContextMenu={(event) => {
          event.preventDefault();
          dismissThumbnail();
          setTabMenu({ tab, x: event.clientX, y: event.clientY });
        }}
        onMouseMove={isActive ? trackGlow : undefined}
        className={`tab-card group flex shrink-0 cursor-pointer select-none flex-col rounded-[5px] border px-2 py-1 transition-colors duration-panel ease-panel ${
          draggedId === tab.id ? 'opacity-40' : ''
        } ${joinTargetId === tab.id ? JOIN_TARGET_CLASS : ''} ${
          isActive
            ? 'tab-glow border-[color:var(--tree-line-active,var(--border-strong))] bg-[color:var(--color-tab-active-bg)] text-fg shadow-[var(--shadow-float)]'
            : `border-transparent text-fg hover:text-fg-prominent ${
                tab.isFlagged ? 'bg-yellow-400/15' : tab.kind === 'pdf' ? PDF_TAB_BG_CLASS : 'bg-[color:var(--color-tab-bg)]'
              }`
        }`}
      >
        <div className="flex items-center gap-2">
          <TabIcon size={ICON_SIZE.md} className={`shrink-0 ${tab.kind === 'pdf' ? 'text-accent-link-broken' : ''}`} />
          {renamingTab?.id === tab.id ? (
            <input
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
              value={renamingTab.value}
              onChange={(event) => setRenamingTab({ id: tab.id, value: event.target.value })}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
              onBlur={() => setRenamingTab(null)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitTabRename();
                if (event.key === 'Escape') setRenamingTab(null);
              }}
              className="min-w-0 flex-1 rounded-row border border-border-strong bg-transparent px-1 font-medium text-fg-prominent outline-none"
              style={{ fontSize: TITLE_CLAMP_STYLE.fontSize }}
            />
          ) : (
            <span className="min-w-0 flex-1 break-words font-medium" style={TITLE_CLAMP_STYLE}>
              {tab.label}
            </span>
          )}
          {tab.kind === 'hub' && <Pill>hub</Pill>}
          {tab.isFlagged && <Flag size={ICON_SIZE.sm} weight="fill" className="shrink-0 text-[color:var(--accent-flag)]" />}
          {tab.closable && (
            <button
              type="button"
              aria-label={`Close ${tab.label}`}
              onClick={(event) => {
                event.stopPropagation();
                const card = event.currentTarget.closest<HTMLElement>('[data-tab-id]');
                const close = () => {
                  syncReorderBaseline();
                  onCloseRef.current(tab.id);
                };
                if (card) {
                  animateTabClose(card, close);
                  if (containerRef.current) followTreeLines(containerRef.current);
                } else close();
              }}
              className={`tab-close flex h-5 w-5 shrink-0 items-center justify-center rounded-row text-fg-faint transition-opacity hover:bg-border-default hover:text-fg-prominent group-hover:opacity-100 ${
                isActive ? 'opacity-100' : 'opacity-0'
              }`}
            >
              <X size={ICON_SIZE.xs} weight="bold" />
            </button>
          )}
        </div>
      </div>
    );
  }

  function renderSplitRow(split: string[]) {
    const splitTabs = split.flatMap((id) => tabs.find((tab) => tab.id === id) ?? []);
    return (
      <SplitTabRow
        key={split.join('|')}
        tabs={splitTabs}
        activeTabId={activeTabId}
        draggedId={draggedId}
        isJoinTarget={joinTargetId !== null && split.includes(joinTargetId)}
        isSeparating={dragIntent === 'separate' && draggedId !== null && split.includes(draggedId)}
        onMouseDown={(tabId, event) => {
          dismissThumbnail();
          handleMouseDown(tabId, SPLIT_PARENT_PATH, event);
        }}
        onMouseEnter={(tabId, event) => {
          if (!event.buttons && !tabMenu && !draggedId) showThumbnail(tabId, event.currentTarget);
        }}
        onMouseLeave={fadeThumbnail}
        onClick={handleClick}
        onContextMenu={(tab, event) => {
          event.preventDefault();
          dismissThumbnail();
          setTabMenu({ tab, x: event.clientX, y: event.clientY });
        }}
        // A segment just goes — collapsing it like a full card would squash the row.
        onClose={(tabId) => {
          dismissThumbnail();
          onCloseRef.current(tabId);
        }}
      />
    );
  }

  function renderGroupHeader(node: TabGroupNode, isCollapsed: boolean) {
    return (
      <div className="group mt-1 flex shrink-0 items-center gap-1 rounded-row px-1 py-0 text-fg-faint">
        <button
          type="button"
          aria-label={isCollapsed ? `Expand ${node.name}` : `Collapse ${node.name}`}
          onClick={() => toggleCollapsed(node.path)}
          className="flex min-w-0 flex-1 items-center gap-1"
        >
          <CaretRight
            size={ICON_SIZE.xs}
            weight="bold"
            className={`tab-folder-caret shrink-0 transition-[transform,color] duration-panel ease-panel ${isCollapsed ? '' : 'rotate-90'}`}
          />
          <span className="min-w-0 flex-1 truncate text-left font-semibold text-fg-prominent" style={{ fontSize: 'var(--font-size-md)' }}>
            {node.name}
          </span>
        </button>
        {/* Single "+" trigger, opacity-revealed on header hover like the old
         *  three-button row. Hovering the trigger itself (the nested
         *  `group/add`) expands the three actions in place to its left — an
         *  inline flex reveal rather than an absolutely-positioned flyout, so
         *  it can't get clipped by the tab list's scroll container and needs
         *  no open/close state: the cursor never leaves `group/add`'s box
         *  moving from the "+" onto the revealed buttons, since they sit
         *  contiguous in the same row. */}
        <div className="group/add relative flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
          <div className="hidden items-center gap-0.5 group-hover/add:flex">
            <PacketIconButton title="New subfolder" onClick={() => handleNewSubfolder(node.path)}>
              <FolderPlus size={ICON_SIZE.sm} />
            </PacketIconButton>
            <PacketIconButton title="New note" onClick={() => onNewNote(node.path)}>
              <FilePlus size={ICON_SIZE.sm} />
            </PacketIconButton>
            <PacketIconButton title="New canvas" onClick={() => onNewCanvas(node.path)}>
              <Stack size={ICON_SIZE.sm} />
            </PacketIconButton>
            <PacketIconButton title="New document" onClick={() => onNewDocument(node.path)}>
              <FileDoc size={ICON_SIZE.sm} />
            </PacketIconButton>
            <PacketIconButton title="Import PDF" isRed onClick={() => onImportPdf(node.path)}>
              <FilePdf size={ICON_SIZE.sm} />
            </PacketIconButton>
          </div>
          <button
            type="button"
            aria-label="Add to this folder"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-row text-fg-faint transition-colors duration-panel ease-panel hover:bg-border-subtle hover:text-fg-prominent"
          >
            <Plus size={ICON_SIZE.sm} />
          </button>
        </div>
      </div>
    );
  }

  /** The rest of a group's own notes — siblings of its open tabs that
   *  aren't themselves open. A plain text trigger, not a toggle: hovering it
   *  opens a `ContextMenu` anchored just under it (`moreNotesPopup` state,
   *  set below) rather than expanding inline, so it stays a compact one-line
   *  affordance regardless of how many notes it's hiding. */
  function renderMoreNotesRow(folderPath: string, count: number) {
    return (
      <button
        key={`${folderPath}::more`}
        type="button"
        aria-haspopup="menu"
        onMouseEnter={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          clearMoreNotesCloseTimer();
          clearMoreNotesOpenTimer();
          moreNotesOpenTimerRef.current = window.setTimeout(() => {
            setMoreNotesPopup({ folderPath, x: rect.right + 4, y: rect.top });
          }, MORE_NOTES_OPEN_DELAY_MS);
        }}
        onMouseLeave={() => {
          clearMoreNotesOpenTimer();
          scheduleMoreNotesClose();
        }}
        className="-mt-2 self-start rounded-row px-1 py-0 text-left text-fg-faint transition-colors duration-panel ease-panel hover:text-fg-muted"
        style={{ fontSize: 'var(--font-size-xs)' }}
      >
        {count} more in this folder
      </button>
    );
  }

  /** Renders a node's own tabs, then each child folder as a header plus —
   *  while expanded — a nested wrapper recursing into that folder's own
   *  children. The wrapper's `border-l` is what draws the filetree guide
   *  line: a real box's border naturally spans exactly its content's
   *  height and stops exactly where that content ends, no measurement
   *  needed. Indentation is likewise just accumulated DOM nesting (each
   *  level's margin/padding split evenly, see GROUP_INDENT_PX) rather than
   *  computed per-row depth math. The "N more" row (see above) only ever
   *  applies to an actual folder — the root bucket (`node.path === ''`)
   *  never has a header of its own, so there's nowhere for it to attach. */
  function renderGroupChildren(node: TabGroupNode) {
    const moreCount = node.path ? countMoreItems(node.path) : 0;
    return (
      <>
        {moreCount > 0 && renderMoreNotesRow(node.path, moreCount)}
        {node.path === '' && splits.map(renderSplitRow)}
        {node.tabs.map((tab) => renderTab(tab, node.path))}
        {node.folders.map((folder) => {
          const isCollapsed = collapsedPaths.has(folder.path);
          return (
            <div key={folder.path} data-folder-group={folder.path} className="flex flex-col gap-1">
              {renderGroupHeader(folder, isCollapsed)}
              {!isCollapsed && (
                <div
                  className="tab-tree-branch flex flex-col gap-[5px]"
                  style={{ '--tree-indent': `${GROUP_INDENT_PX / 2}px` } as CSSProperties}
                >
                  {renderGroupChildren(folder)}
                </div>
              )}
            </div>
          );
        })}
        {pendingNewFolder?.parentPath === node.path && (
          <input
            key="pending-new-folder"
            autoFocus
            value={pendingNewFolder.value}
            onChange={(event) =>
              setPendingNewFolder((current) => (current ? { ...current, value: event.target.value } : current))
            }
            onBlur={() => setPendingNewFolder(null)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitPendingNewFolder();
              if (event.key === 'Escape') setPendingNewFolder(null);
            }}
            className="rounded-row border border-border-strong bg-transparent px-1 py-0 text-left font-semibold text-fg-prominent outline-none"
            style={{ fontSize: 'var(--font-size-md)' }}
          />
        )}
      </>
    );
  }

  // Recomputed from `moreNotesPopup.folderPath` at render time rather than
  // captured when the popup opened, so a note opened elsewhere while it's
  // still up (or the last one clicked from inside it) drops out live instead
  // of leaving a stale entry.
  const moreNotesPopupItems = moreNotesPopup ? buildFolderMenuItems(moreNotesPopup.folderPath, true) : [];

  /** Slides the tab out (like closing it), then hands it to the other workspace. */
  function moveTab(tabId: string, workspaceName: string) {
    const card = containerRef.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(tabId)}"]`);
    const move = () => {
      syncReorderBaseline();
      onMoveToWorkspace(tabId, workspaceName);
    };
    if (card) {
      animateTabClose(card, move);
      if (containerRef.current) followTreeLines(containerRef.current);
    } else move();
  }

  const isMenuTabInSplit = tabMenu !== null && splitTabIds.has(tabMenu.tab.id);
  const tabMenuItems: ContextMenuItem[] = tabMenu
    ? [
        ...(isMenuTabInSplit
          ? [
              { label: 'Exit split view', onSelect: () => onExitSplit(tabMenu.tab.id) },
              { label: 'Remove from split', onSelect: () => onLeaveSplit(tabMenu.tab.id) },
            ]
          : []),
        // A split tab has no title field of its own in the list to rename into.
        ...(isMenuTabInSplit ? [] : [{ label: 'Rename', onSelect: () => setRenamingTab({ id: tabMenu.tab.id, value: tabMenu.tab.label }) }]),
        { label: tabMenu.tab.isFlagged ? 'Remove flag' : 'Flag', onSelect: () => onToggleFlag(tabMenu.tab.id) },
        otherWorkspaces.length > 0
          ? {
              label: 'Move to workspace',
              submenu: otherWorkspaces.map(({ key, label }) => ({
                label,
                onSelect: () => moveTab(tabMenu.tab.id, key),
              })),
            }
          : { label: 'Move to workspace (none other)', disabled: true },
        otherWorkspaces.length > 0
          ? {
              label: 'Duplicate to workspace',
              submenu: otherWorkspaces.map(({ key, label }) => ({
                label,
                onSelect: () => onDuplicateToWorkspace(tabMenu.tab.id, key),
              })),
            }
          : { label: 'Duplicate to workspace (none other)', disabled: true },
        agentMenuItem(agentTargetFromPath(tabMenu.tab.id, false)),
        { label: 'Open in file browser', onSelect: () => onOpenInFileBrowser(tabMenu.tab.id) },
        { label: 'Show in Finder', onSelect: () => onRevealInFinder(tabMenu.tab.id) },
        {
          label: 'Copy path',
          onSelect: () => {
            navigator.clipboard.writeText(tabMenu.tab.id).catch((error: unknown) => {
              console.error('Failed to copy path', error);
            });
          },
        },
      ]
    : [];

  const previewTab = thumbnail ? tabs.find((tab) => tab.id === thumbnail.id) : undefined;
  const draggedTab = draggedId ? tabs.find((tab) => tab.id === draggedId) : undefined;

  return (
    <>
      <div
        ref={containerRef}
        onScroll={dismissThumbnail}
        onWheel={dismissThumbnail}
        data-tab-dragging={draggedId ? '' : undefined}
        className={`flex flex-col gap-[5px] overflow-y-auto ${className ?? ''}`}
      >
        {renderGroupChildren(groupTree)}
      </div>
      <SidebarToggleEffects containerRef={containerRef} onHide={dismissThumbnail} />
      {draggedTab && <TabDragGhost tab={draggedTab} intent={dragIntent} ghostRef={ghostRef} />}
      {thumbnail && previewTab && (
        <TabThumbnail tab={previewTab} vaultRoot={vaultRoot} anchor={thumbnail.anchor} sidebar={thumbnail.sidebar} isOpen={thumbnail.isOpen} />
      )}
      {tabMenu && (
        <ContextMenu x={tabMenu.x} y={tabMenu.y} items={tabMenuItems} onClose={() => setTabMenu(null)} />
      )}
      {moreNotesPopup && moreNotesPopupItems.length > 0 && (
        <ContextMenu
          x={moreNotesPopup.x}
          y={moreNotesPopup.y}
          items={moreNotesPopupItems}
          onClose={() => setMoreNotesPopup(null)}
          onMouseEnter={clearMoreNotesCloseTimer}
          onMouseLeave={scheduleMoreNotesClose}
        />
      )}
    </>
  );
});
