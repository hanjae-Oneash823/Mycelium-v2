import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { animate } from 'framer-motion';
import { CaretRight, Folder, FolderOpen, SquaresFour, Trash } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { FILE_SPRING, prefersReducedMotion, useRowGlide } from './fileMotion';
import { NoteListItem } from './NoteListItem';
import { getDb } from '../db/client';
import type { NoteSummary } from '../db/queries/notes';
import { getCollapsedFolders, setCollapsedFolders } from '../db/queries/folderState';
import { buildFolderTree, flattenTree, type TreeRow } from '../vault/folderTree';
import { uniqueFolderName } from '../vault/folderEngine';
import { RowContextMenus, type RowActionProps, type RowContextMenu } from './RowContextMenus';
import { ROOT_DROP_ID, useTreeDrag } from './useTreeDrag';
import { isTrashFolder, TRASH_COLOR_CLASS } from '../vault/trash';
import { CountBadge } from '../ui/CountBadge';
import { flyCardToTab } from '../layout/flyToTab';

const ROW_HEIGHT_PX = 26;
const OVERSCAN = 12;
const INDENT_PX = 14;
export interface FolderTreeProps extends RowActionProps {
  vaultRoot: string;
  notes: NoteSummary[];
  folderPaths: string[];
  activePath: string | null;
  renamingNoteId: string | null;
  renameValue: string;
  onRenameChange: (value: string) => void;
  onRenameCommit: (note: NoteSummary) => void;
  onRenameCancel: () => void;
  /** Both targets are the destination *parent* folder ('' for the vault
   *  root) — the dragged note/folder keeps its own name, matching
   *  folderEngine.ts's `moveNoteToFolder`/`moveFolder` convention. */
  onMoveNote: (note: NoteSummary, targetParentPath: string) => void;
  onMoveFolder: (folderPath: string, targetParentPath: string) => void;
  onRenameFolder: (folderPath: string, newName: string) => void;
  /** Right-clicking empty tree space (below/between rows) offers this —
   *  same root-level "start naming a new folder" affordance as the
   *  sidebar's own `[+] folder` button. */
  onNewFolderAtRoot: () => void;
  /** Right-clicking a folder's own row offers this — unlike
   *  `onNewFolderAtRoot`'s typed-name input, the new folder is created
   *  immediately (with an auto-generated unique name, see
   *  `uniqueFolderName`) and dropped straight into the same inline rename
   *  box `startFolderRename` already uses for double-click, so the flow is
   *  create-then-rename rather than name-then-create. */
  onNewFolderInFolder: (relativePath: string) => void;
}

/** Stable per-row identity, independent of its position in the flattened
 *  list — used both as the virtualizer's `getItemKey` (so a row keeps its
 *  own React/DOM identity as sibling rows appear and disappear around it,
 *  rather than index-based keys causing an unrelated row to silently
 *  inherit an animation mid-flight) and to look a row up in
 *  `enteringKeys`. */
function rowKey(row: TreeRow): string {
  return row.kind === 'folder' ? `folder:${row.node.path}` : `note:${row.note.id}`;
}

/** The rows inside a folder: everything deeper than its header, up to the next
 *  row at the header's own level. */
function rowsInside(rows: TreeRow[], folderPath: string): { start: number; count: number } {
  const header = rows.findIndex((row) => row.kind === 'folder' && row.node.path === folderPath);
  if (header < 0) return { start: 0, count: 0 };
  const start = header + 1;
  const end = rows.findIndex((row, index) => index >= start && row.depth <= rows[header].depth);
  return { start, count: (end < 0 ? rows.length : end) - start };
}

/** A folder partway through opening or closing. */
interface Accordion {
  path: string;
  isOpening: boolean;
  /** Height of the folder's contents showing right now, and once fully open
   *  (capped at the list's own height; the rest is off-screen anyway). */
  revealedPx: number;
  fullPx: number;
}

function withoutPath(paths: Set<string>, path: string): Set<string> {
  if (!paths.has(path)) return paths;
  const next = new Set(paths);
  next.delete(path);
  return next;
}

/**
 * Sidebar note list, grown from a flat virtualized list into a collapsible
 * folder tree. Still virtualized the same way — the expanded tree is
 * flattened into an ordered row list (`flattenTree`) and only the rows
 * in/near the visible scroll range are mounted.
 *
 * Drag-and-drop (for moving a note or folder into another folder) uses
 * manual pointer tracking rather than the native HTML5 Drag and Drop API,
 * matching TabBar.tsx's tab-reorder drag — `dragstart`/`drop` don't fire
 * reliably inside Tauri's macOS WKWebView. Unlike the tab strip, there's no
 * live-reorder animation here: the pointer just resolves to a single drop
 * target (a folder row, or the root) via `elementFromPoint`, which is
 * highlighted, and the move commits on release.
 *
 * Expand/collapse animation: one spring drives how many pixels of the folder's
 * contents show (`accordion`). The row list given to the virtualizer is cut to
 * that height, the last row partly, so the rows below ride the opening edge and
 * only on-screen rows are ever mounted. A closing folder joins `collapsedPaths`
 * once its spring has finished.
 */
export function FolderTree({
  vaultRoot,
  notes,
  folderPaths,
  activePath,
  renamingNoteId,
  renameValue,
  onSelect,
  onStartRename,
  onRenameChange,
  onRenameCommit,
  onRenameCancel,
  onMoveNote,
  onMoveFolder,
  onRenameFolder,
  onDeleteNote,
  onDeleteFolder,
  onRevealNote,
  onRevealFolder,
  onNewNoteInFolder,
  onNewHubInFolder,
  onNewCanvasInFolder,
  onImportPdfInFolder,
  onRestoreNote,
  onRestoreFolder,
  onEmptyTrash,
  onNewFolderAtRoot,
  onNewFolderInFolder,
}: FolderTreeProps) {
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(new Set());
  const [accordion, setAccordion] = useState<Accordion | null>(null);
  const accordionSpringRef = useRef<{ stop: () => void } | null>(null);
  const [renamingFolderPath, setRenamingFolderPath] = useState<string | null>(null);
  const [folderRenameValue, setFolderRenameValue] = useState('');
  const [rowContextMenu, setRowContextMenu] = useState<RowContextMenu | null>(null);

  // Tracks which `vaultRoot` `collapsedPaths` has finished loading its
  // persisted state for — the persist effect below must not fire on the
  // initial (empty, "everything expanded") state before that load lands, or
  // it would overwrite the vault's saved collapsed set on every app start.
  const loadedForVaultRootRef = useRef<string | null>(null);

  useEffect(() => {
    loadedForVaultRootRef.current = null;
    let cancelled = false;
    void (async () => {
      const db = await getDb(vaultRoot);
      const paths = await getCollapsedFolders(db);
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
    void getDb(vaultRoot).then((db) => setCollapsedFolders(db, [...collapsedPaths]));
  }, [vaultRoot, collapsedPaths]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const { draggedItem, dropTargetId, beginDrag, consumeSuppressedClick, ghost } = useTreeDrag({ onMoveNote, onMoveFolder });

  const root = useMemo(() => buildFolderTree(notes, folderPaths), [notes, folderPaths]);
  const allRows = useMemo(() => flattenTree(root, collapsedPaths), [root, collapsedPaths]);
  const moving = accordion ? rowsInside(allRows, accordion.path) : null;
  const shownInside = accordion && moving ? Math.min(moving.count, Math.ceil(accordion.revealedPx / ROW_HEIGHT_PX)) : 0;
  const rows = moving
    ? [...allRows.slice(0, moving.start + shownInside), ...allRows.slice(moving.start + moving.count)]
    : allRows;

  function isMovingRow(index: number): boolean {
    return moving !== null && index >= moving.start && index < moving.start + shownInside;
  }

  function rowHeight(index: number): number {
    if (!accordion || !moving || !isMovingRow(index)) return ROW_HEIGHT_PX;
    return Math.min(ROW_HEIGHT_PX, accordion.revealedPx - (index - moving.start) * ROW_HEIGHT_PX);
  }

  useEffect(() => () => accordionSpringRef.current?.stop(), []);

  useRowGlide({
    getContainer: () => scrollRef.current,
    version: root,
    view: `${accordion?.path ?? ''}\n${[...collapsedPaths].join('\n')}`,
    getPositions: () => new Map(allRows.map((row, index) => [rowKey(row), index * ROW_HEIGHT_PX])),
  });

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: rowHeight,
    overscan: OVERSCAN,
    getItemKey: (index) => rowKey(rows[index]),
  });

  function toggleCollapsed(path: string) {
    accordionSpringRef.current?.stop();
    // Clicked again mid-move: turn around from where it is.
    const current = accordion?.path === path ? accordion : null;
    const isOpening = current ? !current.isOpening : collapsedPaths.has(path);
    // Another folder still closing is finished off at once.
    const settled = accordion && !current && !accordion.isOpening ? new Set(collapsedPaths).add(accordion.path) : collapsedPaths;
    const expanded = withoutPath(settled, path);

    const finish = () => {
      setAccordion(null);
      if (!isOpening) setCollapsedPaths((prev) => new Set(prev).add(path));
    };

    // The contents stay in the list while they move, whichever way that is.
    setCollapsedPaths(expanded);
    const contentPx = rowsInside(flattenTree(root, expanded), path).count * ROW_HEIGHT_PX;
    const fullPx = Math.min(contentPx, scrollRef.current?.clientHeight ?? contentPx);
    if (fullPx === 0 || prefersReducedMotion()) {
      finish();
      return;
    }

    const show = (revealedPx: number) => setAccordion({ path, isOpening, revealedPx: Math.max(0, revealedPx), fullPx });
    const from = current?.revealedPx ?? (isOpening ? 0 : fullPx);
    show(from);
    accordionSpringRef.current = animate(from, isOpening ? fullPx : 0, { ...FILE_SPRING, onUpdate: show, onComplete: finish });
  }

  function startFolderRename(node: { path: string; name: string }) {
    setRenamingFolderPath(node.path);
    setFolderRenameValue(node.name);
  }

  function commitFolderRename(path: string) {
    const name = folderRenameValue.trim();
    setRenamingFolderPath(null);
    if (!name || name === path.split('/').pop()) return;
    onRenameFolder(path, name);
  }

  /** Creates a new folder under `parentPath` immediately (auto-named to
   *  avoid a collision with an existing sibling) and drops straight into
   *  that folder's inline rename box — same "create then let the user
   *  retype the name" flow `startFolderRename` gives a double-click,
   *  applied to a brand-new folder instead of an existing one. */
  function handleNewFolderHere(parentPath: string) {
    const name = uniqueFolderName(folderPaths, parentPath);
    const path = parentPath ? `${parentPath}/${name}` : name;
    onNewFolderInFolder(path);
    // The new folder's own row (and its rename box) only renders if
    // `parentPath` is expanded — right-clicking a folder doesn't require it
    // to already be open, so make sure it is.
    setCollapsedPaths((prev) => withoutPath(prev, parentPath));
    setRenamingFolderPath(path);
    setFolderRenameValue(name);
  }

  /** Opens a note and flies the clicked row into its sidebar tab — the
   *  animation must start first, while `source` still exists. */
  function openNote(path: string, source: Element) {
    flyCardToTab(source, `${vaultRoot}/${path}`);
    onSelect(path);
  }

  function guardedClick(handler: () => void) {
    if (!consumeSuppressedClick()) handler();
  }

  /** One thin vertical line per ancestor level, so a deeply nested row's
   *  lineage back up to the root stays traceable at a glance rather than
   *  relying on indentation alone. Deliberately not "elbowed" to the last
   *  child at each level (the classic └─ tree look) — plain continuous
   *  lines needed no extra bookkeeping in flattenTree and read clearly
   *  enough at the shallow depths a note vault actually reaches. */
  function renderIndentGuides(depth: number) {
    return Array.from({ length: depth }, (_, level) => (
      <div
        key={level}
        aria-hidden
        className="pointer-events-none absolute top-0 h-full w-px bg-border"
        style={{ left: level * INDENT_PX + INDENT_PX / 2 }}
      />
    ));
  }

  function renderRow(row: TreeRow) {
    const indent = row.depth * INDENT_PX;

    if (row.kind === 'folder') {
      const { node } = row;
      const isCollapsed = accordion?.path === node.path ? !accordion.isOpening : collapsedPaths.has(node.path);
      const isDragging = draggedItem?.kind === 'folder' && draggedItem.path === node.path;
      const isDropTarget = dropTargetId === node.path && !isDragging;

      if (renamingFolderPath === node.path) {
        return (
          <input
            autoFocus
            value={folderRenameValue}
            onChange={(event) => setFolderRenameValue(event.target.value)}
            onBlur={() => setRenamingFolderPath(null)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitFolderRename(node.path);
              if (event.key === 'Escape') setRenamingFolderPath(null);
            }}
            style={{ paddingLeft: indent, fontSize: 'var(--font-size-md)' }}
            className="w-full rounded-row border border-border-strong bg-transparent px-1 text-left text-fg-prominent outline-none"
          />
        );
      }

      return (
        <div
          data-drop-id={node.path}
          onMouseDown={isTrashFolder(node.path) ? undefined : (event) => beginDrag({ kind: 'folder', path: node.path }, event)}
          onClick={() => guardedClick(() => toggleCollapsed(node.path))}
          onDoubleClick={isTrashFolder(node.path) ? undefined : () => startFolderRename(node)}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setRowContextMenu({ kind: 'folder', node, x: event.clientX, y: event.clientY });
          }}
          style={{ paddingLeft: indent, fontSize: 'var(--font-size-md)' }}
          className={`flex w-full cursor-pointer select-none items-center gap-1.5 truncate rounded-row border px-1.5 py-0.5 text-left transition-colors duration-hover ease-panel ${
            isDropTarget
              ? 'border-accent-link bg-border-subtle text-fg-prominent'
              : 'border-transparent text-fg-prominent hover:bg-border-subtle'
          } ${isDragging ? 'opacity-40' : ''}`}
        >
          <CaretRight
            size={ICON_SIZE.xs}
            weight="bold"
            className={`shrink-0 transition-transform duration-200 ease-panel ${isCollapsed ? '' : 'rotate-90'}`}
          />
          {isTrashFolder(node.path) ? (
            <Trash size={ICON_SIZE.sm} weight="regular" className={`shrink-0 ${TRASH_COLOR_CLASS}`} />
          ) : isCollapsed ? (
            <Folder size={ICON_SIZE.sm} weight="regular" className="shrink-0" />
          ) : (
            <FolderOpen size={ICON_SIZE.sm} weight="regular" className="shrink-0" />
          )}
          <span className="flex-1 truncate">{node.name}</span>
          {node.noteCount > 0 && <CountBadge count={node.noteCount} size="sm" tone={isTrashFolder(node.path) ? 'orange' : 'green'} className="mr-1" />}
        </div>
      );
    }

    if (row.kind === 'hub') {
      // Deliberately distinct from both folder rows (accent-tag, `[name]`)
      // and ordinary note rows (plain fg-muted title): a left accent stripe
      // + dashboard icon marks this as the folder's one pinned hub, not
      // just another note living in it. Not draggable — a hub's file
      // location *is* the folder it represents, so moving it out would
      // silently strip that folder of its hub.
      return (
        <div
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setRowContextMenu({ kind: 'note', note: row.note, x: event.clientX, y: event.clientY });
          }}
          onClickCapture={(event) => {
            if (consumeSuppressedClick()) event.stopPropagation();
          }}
          style={{ paddingLeft: indent }}
        >
          <button
            type="button"
            onClick={(event) => openNote(row.note.path, event.currentTarget)}
            className={`flex w-full items-center gap-1.5 truncate rounded-row py-0.5 pl-1.5 text-left transition-colors duration-hover ease-panel ${
              activePath === row.note.path ? 'bg-border-default text-fg' : 'text-accent-link hover:bg-border-subtle'
            }`}
            style={{ fontSize: 'var(--font-size-sm)' }}
          >
            <SquaresFour size={ICON_SIZE.sm} weight="bold" className="shrink-0" />
            <span className="truncate">{row.note.title}</span>
          </button>
        </div>
      );
    }

    const { note, folderPath } = row;
    const isDragging = draggedItem?.kind === 'note' && draggedItem.note.id === note.id;

    return (
      <div
        // Note rows carry a drop-id purely so hovering one resolves to its
        // *containing folder* as the target (see beginDrag's elementFromPoint
        // lookup) — the visual "drop here" highlight only ever appears on
        // that folder's own header row, so nothing here reacts to
        // dropTargetId; highlighting every note row in the target folder at
        // once read as noisy rather than clear.
        data-drop-id={folderPath || undefined}
        onMouseDown={(event) => beginDrag({ kind: 'note', note }, event)}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setRowContextMenu({ kind: 'note', note, x: event.clientX, y: event.clientY });
        }}
        onClickCapture={(event) => {
          if (consumeSuppressedClick()) event.stopPropagation();
        }}
        style={{ paddingLeft: indent }}
        className={isDragging ? 'opacity-40' : ''}
      >
        <NoteListItem
          note={note}
          isActive={activePath === note.path}
          isRenaming={renamingNoteId === note.id}
          renameValue={renameValue}
          onSelect={(source) => openNote(note.path, source)}
          onStartRename={() => onStartRename(note)}
          onRenameChange={onRenameChange}
          onRenameCommit={() => onRenameCommit(note)}
          onRenameCancel={onRenameCancel}
        />
      </div>
    );
  }

  return (
    <>
      <div
        ref={scrollRef}
        data-drop-id={ROOT_DROP_ID}
        onContextMenu={(event) => {
          event.preventDefault();
          setRowContextMenu({ kind: 'empty', node: root, x: event.clientX, y: event.clientY });
        }}
        // -mr-3.5 runs the scroll container out to the panel's edge (packet's
        // px-1.5 + panel's px-2) so the scrollbar sits flush; pr-2.5 pads the
        // rows back to match the tab list in the left sidebar.
        className="sidebar-scroll -mr-3.5 min-h-0 flex-1 overflow-y-auto pr-2.5"
      >
        {rows.length === 0 ? (
          <span className="px-1 text-fg-faint" style={{ fontSize: 'var(--font-size-sm)' }}>
            no notes
          </span>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const row = rows[virtualRow.index];
              const isMoving = isMovingRow(virtualRow.index);
              return (
                <div
                  key={virtualRow.key}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                    ...(isMoving && accordion && { overflow: 'hidden', opacity: Math.min(1, accordion.revealedPx / accordion.fullPx) }),
                  }}
                >
                  <div data-row-key={rowKey(row)} className="relative overflow-hidden" style={{ height: ROW_HEIGHT_PX }}>
                    {renderIndentGuides(row.depth)}
                    {renderRow(row)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {ghost}
      <RowContextMenus
        menu={rowContextMenu}
        vaultRoot={vaultRoot}
        onClose={() => setRowContextMenu(null)}
        onSelect={onSelect}
        onStartRename={onStartRename}
        onDeleteNote={onDeleteNote}
        onDeleteFolder={onDeleteFolder}
        onRevealNote={onRevealNote}
        onRevealFolder={onRevealFolder}
        onNewNoteInFolder={onNewNoteInFolder}
        onNewHubInFolder={onNewHubInFolder}
        onNewCanvasInFolder={onNewCanvasInFolder}
        onImportPdfInFolder={onImportPdfInFolder}
        onRestoreNote={onRestoreNote}
        onRestoreFolder={onRestoreFolder}
        onEmptyTrash={onEmptyTrash}
        onStartFolderRename={startFolderRename}
        onNewFolderHere={handleNewFolderHere}
        onNewFolderInEmpty={onNewFolderAtRoot}
      />
    </>
  );
}
