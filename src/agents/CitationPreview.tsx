import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { ArrowSquareOut, X } from '@phosphor-icons/react';
import { CanvasThumbnail } from '../canvas/CanvasThumbnail';
import { ICON_SIZE } from '../design/icons';
import { PdfThumbnail } from '../layout/TabThumbnail';
import { parseTabs } from '../editor/noteTabs';
import { saveScrollPosition } from '../editor/editorScrollMemory';
import { saveSpot } from '../pdf/pdfNavigation';
import { parseCitation, type Citation } from '../rag/ragContext';
import { MarkdownContent, type OpenWikilink } from '../ui/MarkdownContent';
import { CANVAS_EXTENSION } from '../vault/canvasTypes';
import { extractLegacyFrontmatter } from '../vault/parseFrontmatter';
import { CitationFullView, Message, isNote, isPdf } from './CitationFullView';
import { noteSection, pdfPage } from './citationTarget';

/** Hover this long before the thumbnail shows, so passing over a link doesn't flash one. */
const HOVER_DELAY_MS = 350;
const THUMB = { width: 240, height: 170 };
const THUMB_TITLE_PX = 28;
/** The popup's largest size; it shrinks to the agent area, minus this margin all round. */
const POPUP = { width: 960, height: 880, margin: 24 };
/** The popup's 1px border, both sides. */
const POPUP_BORDER_X = 2;
/** Keep in step with `citation-popup-out` in global.css. */
const POPUP_EXIT_MS = 160;
/** Space between a card and its link, and from the window edges. */
const GAP_PX = 6;
/** Characters of a note shown when the citation names no section (or a missing one). */
const NOTE_PREVIEW_CHARS = 2400;

function nameOf({ path, locator }: Citation): string {
  const name = path.replace(/^.*\//, '').replace(/\.md$/i, '');
  return locator ? `${name} › ${locator}` : name;
}

/** Below the link when the card fits there, else above; clamped into the window. */
function placeCard(anchor: DOMRect, width: number, height: number): { left: number; top: number } {
  const left = Math.max(GAP_PX, Math.min(anchor.left, window.innerWidth - width - GAP_PX));
  const below = anchor.bottom + GAP_PX;
  const top = below + height + GAP_PX <= window.innerHeight ? below : Math.max(GAP_PX, anchor.top - GAP_PX - height);
  return { left, top };
}

type NotePreview = { state: 'loading' } | { state: 'ready'; text: string } | { state: 'error' };

/** The cited section of a note, or its start when no section is named (or found). */
function NoteContent({ absolutePath, locator }: { absolutePath: string; locator: string }) {
  const [preview, setPreview] = useState<NotePreview>({ state: 'loading' });
  useEffect(() => {
    let isCancelled = false;
    invoke<string>('read_note', { path: absolutePath }).then(
      (raw) => {
        if (isCancelled) return;
        const { body } = extractLegacyFrontmatter(raw);
        const section = locator ? noteSection(body, locator) : null;
        const text = section?.text ?? parseTabs(body.slice(0, NOTE_PREVIEW_CHARS)).find((tab) => tab.text.trim())?.text ?? '';
        setPreview({ state: 'ready', text: text.trim() });
      },
      () => { if (!isCancelled) setPreview({ state: 'error' }); },
    );
    return () => { isCancelled = true; };
  }, [absolutePath, locator]);

  if (preview.state === 'loading') return <Message>Loading…</Message>;
  if (preview.state === 'error') return <Message>Not found in the vault.</Message>;
  if (!preview.text) return <Message>Nothing to preview.</Message>;
  return <MarkdownContent text={preview.text} />;
}

/** The hover thumbnail's body: a PDF page, a note section, or a canvas miniature; `size` bounds a PDF page's canvas. */
function CitationContent({ vaultRoot, citation, size }: { vaultRoot: string; citation: Citation; size: { width: number; height: number } }) {
  const absolutePath = `${vaultRoot}/${citation.path}`;
  if (isPdf(citation.path)) {
    return <PdfThumbnail path={absolutePath} page={pdfPage(citation.locator) ?? 1} maxWidth={size.width} maxHeight={size.height} />;
  }
  if (isNote(citation.path)) return <NoteContent absolutePath={absolutePath} locator={citation.locator} />;
  if (citation.path.endsWith(CANVAS_EXTENSION)) return <div className="m-auto"><CanvasThumbnail vaultRoot={vaultRoot} path={citation.path} /></div>;
  return <Message>No preview for this file type.</Message>;
}

interface Shown {
  target: string;
  citation: Citation;
  anchor: DOMRect;
}

function Thumbnail({ vaultRoot, shown }: { vaultRoot: string; shown: Shown }) {
  const height = THUMB.height + THUMB_TITLE_PX;
  const { left, top } = placeCard(shown.anchor, THUMB.width, height);
  return createPortal(
    <div
      inert
      aria-hidden="true"
      className="tab-thumbnail-enter pointer-events-none fixed z-50 flex flex-col overflow-hidden rounded-[6px] border border-border bg-bg-packet shadow-[var(--shadow-float)]"
      style={{ left, top, width: THUMB.width, height, fontSize: 'var(--font-size-xs)' }}
    >
      <div className="shrink-0 truncate border-b border-border-subtle px-2.5 py-1.5 font-semibold text-fg-prominent">{nameOf(shown.citation)}</div>
      <div className="flex min-h-0 flex-1 overflow-hidden bg-bg px-2.5 pt-2 [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">
        <CitationContent vaultRoot={vaultRoot} citation={shown.citation} size={{ width: THUMB.width - 20, height: THUMB.height - 12 }} />
      </div>
    </div>,
    document.body,
  );
}

interface PopupProps {
  vaultRoot: string;
  shown: Shown;
  /** The agent view's box, viewport px: the popup centers in it. */
  area: DOMRect;
  isClosing: boolean;
  onOpenTab: () => void;
  /** A link clicked inside the preview (vault-relative). */
  onNavigate: (relativePath: string) => void;
  onClose: () => void;
}

/** Centered in the agent area, as large as fits up to `POPUP`; it grows out of the clicked link and shrinks back into it. */
function Popup({ vaultRoot, shown, area, isClosing, onOpenTab, onNavigate, onClose }: PopupProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const width = Math.max(0, Math.min(POPUP.width, area.width - 2 * POPUP.margin));
  const height = Math.max(0, Math.min(POPUP.height, area.height - 2 * POPUP.margin));
  const left = area.left + (area.width - width) / 2;
  const top = area.top + (area.height - height) / 2;
  const origin = `${shown.anchor.left + shown.anchor.width / 2 - left}px ${shown.anchor.top + shown.anchor.height / 2 - top}px`;

  useEffect(() => {
    if (isClosing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key !== ' ') return;
      // Space still types in the composer (or any field) while a preview is open.
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      event.preventDefault();
      onClose();
    };
    // A press on a citation link is left to its click: the same link toggles, another replaces.
    const onDown = (event: MouseEvent) => {
      const target = event.target as Element;
      if (!cardRef.current?.contains(target) && !target.closest?.('[data-wikilink]')) onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [isClosing, onClose]);

  return createPortal(
    <div
      ref={cardRef}
      role="dialog"
      aria-label={`Preview of ${nameOf(shown.citation)}`}
      inert={isClosing}
      className={`${isClosing ? 'citation-popup-out' : 'citation-popup-in'} fixed z-50 flex flex-col overflow-hidden rounded-chat border border-border bg-bg-packet shadow-[var(--shadow-float)]`}
      style={{ left, top, width, height, transformOrigin: origin, fontSize: 'var(--font-size-sm)' }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle px-3 py-1.5">
        <span className="min-w-0 flex-1 truncate font-semibold text-fg-prominent">{nameOf(shown.citation)}</span>
        <button
          type="button"
          onClick={onOpenTab}
          className="flex shrink-0 items-center gap-1 rounded-row px-1.5 py-0.5 text-fg-muted transition-colors duration-panel ease-panel hover:bg-[color-mix(in_srgb,var(--fg-full)_10%,transparent)] hover:text-fg-prominent"
          style={{ fontSize: 'var(--font-size-xs)' }}
        >
          <ArrowSquareOut size={ICON_SIZE.sm} />
          open as tab
        </button>
        <button type="button" aria-label="Close preview" onClick={onClose} className="flex shrink-0 text-fg-faint hover:text-fg-prominent">
          <X size={ICON_SIZE.sm} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col bg-bg">
        <CitationFullView vaultRoot={vaultRoot} citation={shown.citation} width={width - POPUP_BORDER_X} onNavigate={onNavigate} />
      </div>
    </div>,
    document.body,
  );
}

/** Lands the next open on the cited spot: a PDF's page, or a note's heading (in its first tab,
 *  which is the one the editor opens on). Only a fresh open restores it, not a tab already showing. */
async function rememberSpot(vaultRoot: string, { path, locator }: Citation): Promise<void> {
  const absolutePath = `${vaultRoot}/${path}`;
  if (!locator) return;
  if (isPdf(path)) {
    const page = pdfPage(locator);
    if (page) saveSpot(absolutePath, { page, fraction: 0 });
    return;
  }
  if (!isNote(path)) return;
  const raw = await invoke<string>('read_note', { path: absolutePath });
  const section = noteSection(parseTabs(raw)[0]?.text ?? '', locator);
  if (section) saveScrollPosition(absolutePath, section.start);
}

interface CitationPreviewOptions {
  vaultRoot: string | null | undefined;
  onOpenPath?: (relativePath: string) => void;
  /** A target that isn't a path in this vault. */
  onInvalid?: (target: string) => void;
}

/** Citation previews for a chat: hover a `[[link]]` for a thumbnail, click it for a popup with "open as tab".
 *  Put `areaRef` on the agent view (the popup centers in it), spread `hoverProps` on the message list, render `overlay` anywhere. */
export function useCitationPreview({ vaultRoot, onOpenPath, onInvalid }: CitationPreviewOptions) {
  const [hovered, setHovered] = useState<Shown | null>(null);
  const [opened, setOpened] = useState<{ shown: Shown; area: DOMRect; isClosing: boolean } | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const exitTimer = useRef<number | undefined>(undefined);
  const hoveredLink = useRef<Element | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => {
    window.clearTimeout(hoverTimer.current);
    window.clearTimeout(exitTimer.current);
  }, []);

  /** Plays the exit, then unmounts. */
  const close = () => {
    window.clearTimeout(exitTimer.current);
    setOpened((current) => (current && !current.isClosing ? { ...current, isClosing: true } : current));
    exitTimer.current = window.setTimeout(() => setOpened(null), POPUP_EXIT_MS);
  };

  const open: OpenWikilink = (target, anchor) => {
    const citation = parseCitation(target);
    if (!citation) {
      onInvalid?.(target);
      return;
    }
    window.clearTimeout(hoverTimer.current);
    setHovered(null);
    // No vault to read from: open it straight away, as before previews.
    if (!vaultRoot || !anchor) {
      onOpenPath?.(citation.path);
      return;
    }
    const area = areaRef.current?.getBoundingClientRect();
    if (!area) return;
    if (opened && !opened.isClosing && opened.shown.target === target) {
      close();
      return;
    }
    window.clearTimeout(exitTimer.current);
    setOpened({ shown: { target, citation, anchor: anchor.getBoundingClientRect() }, area, isClosing: false });
  };

  const hoverProps = {
    onMouseOver: (event: ReactMouseEvent) => {
      const link = (event.target as Element).closest('[data-wikilink]');
      if (link === hoveredLink.current) return;
      hoveredLink.current = link;
      window.clearTimeout(hoverTimer.current);
      setHovered(null);
      const target = link?.getAttribute('data-wikilink');
      const citation = target ? parseCitation(target) : null;
      if (!link || !target || !citation || !vaultRoot) return;
      hoverTimer.current = window.setTimeout(
        () => setHovered({ target, citation, anchor: link.getBoundingClientRect() }),
        HOVER_DELAY_MS,
      );
    },
    onMouseLeave: () => {
      hoveredLink.current = null;
      window.clearTimeout(hoverTimer.current);
      setHovered(null);
    },
  };

  const openTab = (shown: Shown) => {
    close();
    const openIt = () => onOpenPath?.(shown.citation.path);
    if (!vaultRoot) return openIt();
    // A spot that can't be found still opens the file, at its usual place.
    rememberSpot(vaultRoot, shown.citation).then(openIt, (error: unknown) => {
      console.error('[agents] citation spot', error);
      openIt();
    });
  };

  const overlay = vaultRoot ? (
    <>
      {hovered && hovered.target !== opened?.shown.target && <Thumbnail vaultRoot={vaultRoot} shown={hovered} />}
      {opened && (
        <Popup
          // Keyed by link: another citation mounts a fresh popup, so it grows in again.
          key={opened.shown.target}
          vaultRoot={vaultRoot}
          shown={opened.shown}
          area={opened.area}
          isClosing={opened.isClosing}
          onOpenTab={() => openTab(opened.shown)}
          onNavigate={(path) => {
            close();
            onOpenPath?.(path);
          }}
          onClose={close}
        />
      )}
    </>
  ) : null;

  return { open, hoverProps, overlay, areaRef };
}
