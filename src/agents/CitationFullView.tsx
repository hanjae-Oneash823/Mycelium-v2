// The click popup's body: the whole cited file, scrolled to (and marking) the cited part.
// The hover thumbnail shows only the cited part; see CitationPreview.tsx.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState, Prec } from '@codemirror/state';
import { EditorView, RectangleMarker, layer } from '@codemirror/view';
import { EditorContent, useEditor } from '@tiptap/react';
import { buildDocExtensions } from '../document/docExtensions';
import '../document/document.css';
import { markdownSetup } from '../editor/extensions/markdownSetup';
import { parseTabs } from '../editor/noteTabs';
import { useSmoothWheelScroll } from '../layout/useSmoothWheelScroll';
import type { Citation } from '../rag/ragContext';
import { CANVAS_EXTENSION } from '../vault/canvasTypes';
import { isDocPath, pageGeometry, parseDocFile, type DocFile } from '../vault/docTypes';
import { extractLegacyFrontmatter } from '../vault/parseFrontmatter';
import { CanvasCitationView } from './CanvasCitationView';
import { PdfCitationView } from './PdfCitationView';
import { noteSection, pdfPage } from './citationTarget';

/** The scroll box the popup puts its body in: lazy PDF pages watch it. */
export const PREVIEW_SCROLL_ATTR = 'data-preview-scroll';
/** The element a view marks as the cited part; it's scrolled to once the view is ready. */
const FOCUS_ATTR = 'data-citation-focus';
export const focusProps = { [FOCUS_ATTR]: '' };
/** The tint on a cited canvas item. */
export const FOCUS_CLASS = 'rounded-row ring-1 ring-[color-mix(in_srgb,var(--accent-link)_55%,transparent)] bg-[color-mix(in_srgb,var(--accent-link)_8%,transparent)]';
/** Scroller's px-4, both sides. */
const SCROLLER_PADDING_X = 32;

export const isPdf = (path: string) => /\.pdf$/i.test(path);
export const isNote = (path: string) => /\.md$/i.test(path);
const isCanvas = (path: string) => path.endsWith(CANVAS_EXTENSION);

export function Message({ children }: { children: ReactNode }) {
  return <p className="m-auto py-4 text-fg-faint">{children}</p>;
}

type Loaded<T> = { state: 'loading' } | { state: 'ready'; value: T } | { state: 'error' };

/** Reads and parses a vault file, again whenever the path or `parse` changes. */
export function useFile<T>(absolutePath: string, parse: (raw: string) => T): Loaded<T> {
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: 'loading' });
  useEffect(() => {
    let isCancelled = false;
    setLoaded({ state: 'loading' });
    invoke<string>('read_note', { path: absolutePath })
      .then((raw) => { if (!isCancelled) setLoaded({ state: 'ready', value: parse(raw) }); })
      .catch((error: unknown) => {
        console.error('[agents] citation preview', absolutePath, error);
        if (!isCancelled) setLoaded({ state: 'error' });
      });
    return () => { isCancelled = true; };
  }, [absolutePath, parse]);
  return loaded;
}

/** Once `isReady`, scrolls the popup to the focus-marked element inside the returned ref. */
export function useScrollToFocus<T extends HTMLElement>(isReady: boolean, block: ScrollLogicalPosition = 'start') {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (isReady) ref.current?.querySelector(`[${FOCUS_ATTR}]`)?.scrollIntoView({ block, inline: 'center' });
  }, [isReady, block]);
  return ref;
}

// ---- notes ----

/** The tab holding the cited section (else the first with text), and where that section sits in it. */
function noteParser(locator: string) {
  return (raw: string) => {
    const tabs = parseTabs(extractLegacyFrontmatter(raw).body);
    const cited = locator ? tabs.map((tab) => ({ tab, section: noteSection(tab.text, locator) })).find(({ section }) => section) : undefined;
    if (cited?.section) return { text: cited.tab.text, section: { from: cited.section.start, to: cited.section.start + cited.section.text.length } };
    return { text: (tabs.find((tab) => tab.text.trim()) ?? tabs[0])?.text ?? '', section: null };
  };
}

/** Horizontal padding of the note's text in the popup. */
const NOTE_PADDING_X = 20;
/** The section box stands off the text by this much. */
const SECTION_BOX_OUTSET = 10;
/** Parse the whole note before the first paint (else only its first 3000 characters are, and the
 *  rest shows as raw markdown until the background parse lands); a huge note stops here and catches up after. */
const PARSE_BUDGET_MS = 200;

/** Fits the note editor's look to the popup: its own scroller fills the body, less padding. */
const popupNoteTheme = Prec.highest(EditorView.theme({
  '&': { height: '100%' },
  '.cm-content': { padding: `12px ${NOTE_PADDING_X}px 32px`, maxWidth: 'none' },
  '.cm-citation-focus': {
    backgroundColor: 'color-mix(in srgb, var(--accent-link) 8%, transparent)',
    borderLeft: '2px solid color-mix(in srgb, var(--accent-link) 60%, transparent)',
    borderRadius: '6px',
  },
}));

/** One box behind the whole cited section, from its heading's text to its last line. Per-line
 *  tints break up on the padding and indents headings and list items carry. */
function sectionBox(from: number, to: number) {
  return layer({
    above: false,
    class: 'cm-citation-focus-layer',
    update: (update) => update.geometryChanged || update.viewportChanged,
    markers(view) {
      // Marker coordinates are relative to the scroller's content origin, unscaled (the popup animates a scale).
      const scroller = view.scrollDOM.getBoundingClientRect();
      const originX = scroller.left - view.scrollDOM.scrollLeft * view.scaleX;
      const originY = scroller.top - view.scrollDOM.scrollTop * view.scaleY;
      const documentTop = (view.documentTop - originY) / view.scaleY;
      const headingTop = view.coordsAtPos(from, 1)?.top;
      const top = headingTop === undefined
        ? documentTop + view.lineBlockAt(from).top
        : (headingTop - originY) / view.scaleY - SECTION_BOX_OUTSET;
      const bottom = documentTop + view.lineBlockAt(to).bottom;
      const content = view.contentDOM.getBoundingClientRect();
      const inset = NOTE_PADDING_X - SECTION_BOX_OUTSET;
      return [new RectangleMarker('cm-citation-focus', (content.left - originX) / view.scaleX + inset, top, content.width / view.scaleX - 2 * inset, bottom - top)];
    },
  });
}

/** Read-only, with the note editor's own formatting; opens scrolled to the cited section, which is boxed. */
function NoteEditor({ vaultRoot, text, section, onNavigate }: {
  vaultRoot: string;
  text: string;
  section: { from: number; to: number } | null;
  onNavigate: (relativePath: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const navigateRef = useRef(onNavigate);
  navigateRef.current = onNavigate;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const initial = EditorState.create({
      doc: text,
      extensions: [
        ...markdownSetup(vaultRoot, (path) => navigateRef.current(path), true),
        ...(section ? [sectionBox(section.from, section.to)] : []),
        popupNoteTheme,
      ],
    });
    ensureSyntaxTree(initial, initial.doc.length, PARSE_BUDGET_MS);
    const view = new EditorView({
      parent: host,
      // An empty transaction moves the tree ensureSyntaxTree finished into the state, so the first paint has it.
      state: initial.update({}).state,
      // The constructor option, not a scroll after mount: the editor notes that only this
      // lets hideSyntaxPlugin build its decorations for the jumped-to viewport.
      scrollTo: section ? EditorView.scrollIntoView(section.from, { y: 'start', yMargin: 24 }) : undefined,
    });
    return () => view.destroy();
  }, [vaultRoot, text, section?.from, section?.to]);

  return <div ref={hostRef} className="h-full min-h-0 min-w-0 flex-1" />;
}

function NoteView({ vaultRoot, absolutePath, locator, onNavigate }: { vaultRoot: string; absolutePath: string; locator: string; onNavigate: (relativePath: string) => void }) {
  const parse = useMemo(() => noteParser(locator), [locator]);
  const loaded = useFile(absolutePath, parse);
  if (loaded.state === 'loading') return <Message>Loading…</Message>;
  if (loaded.state === 'error') return <Message>Not found in the vault.</Message>;
  if (!loaded.value.text.trim()) return <Message>Nothing to preview.</Message>;
  return <NoteEditor vaultRoot={vaultRoot} text={loaded.value.text} section={loaded.value.section} onNavigate={onNavigate} />;
}

/** A plain scrolling body, for the views that don't scroll themselves. */
function Scroller({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useSmoothWheelScroll(ref);
  return (
    <div ref={ref} {...{ [PREVIEW_SCROLL_ATTR]: '' }} className="thin-scrollbar flex min-h-0 min-w-0 flex-1 flex-col overflow-auto px-4 py-3">
      {children}
    </div>
  );
}

// ---- documents (.axdoc) ----

/** Read-only, one continuous sheet (no pagination), zoomed down to fit the popup. */
function DocSheet({ vaultRoot, doc, width }: { vaultRoot: string; doc: DocFile; width: number }) {
  const { pageWidth, marginLeft } = pageGeometry(doc.page);
  const extensions = useMemo(
    () => buildDocExtensions(vaultRoot, doc.page).filter((extension) => extension.name !== 'PaginationPlus'),
    [vaultRoot, doc.page],
  );
  const editor = useEditor({
    extensions,
    content: doc.content,
    editable: false,
    editorProps: { attributes: { style: `width: ${pageWidth - 2 * marginLeft}px; padding: ${marginLeft}px` } },
  });
  if (!editor) return null;
  return (
    <div className="doc-root doc-sheet mx-auto" style={{ zoom: Math.min(1, width / pageWidth) }}>
      <EditorContent editor={editor} />
    </div>
  );
}

function DocView({ vaultRoot, absolutePath, width }: { vaultRoot: string; absolutePath: string; width: number }) {
  const loaded = useFile(absolutePath, parseDocFile);
  if (loaded.state === 'loading') return <Message>Loading…</Message>;
  if (loaded.state === 'error') return <Message>Couldn’t open this document.</Message>;
  return <DocSheet vaultRoot={vaultRoot} doc={loaded.value} width={width} />;
}

/** The whole cited file, filling the popup body (`width` px wide); a link inside a note opens via `onNavigate`. */
export function CitationFullView({ vaultRoot, citation, width, onNavigate }: {
  vaultRoot: string;
  citation: Citation;
  width: number;
  onNavigate: (relativePath: string) => void;
}) {
  const absolutePath = `${vaultRoot}/${citation.path}`;
  const innerWidth = width - SCROLLER_PADDING_X;
  if (isPdf(citation.path)) return <PdfCitationView absolutePath={absolutePath} focusPage={pdfPage(citation.locator)} width={width} />;
  if (isNote(citation.path)) return <NoteView vaultRoot={vaultRoot} absolutePath={absolutePath} locator={citation.locator} onNavigate={onNavigate} />;
  if (isDocPath(citation.path)) return <Scroller><DocView vaultRoot={vaultRoot} absolutePath={absolutePath} width={innerWidth} /></Scroller>;
  if (isCanvas(citation.path)) return <Scroller><CanvasCitationView absolutePath={absolutePath} locator={citation.locator} width={innerWidth} /></Scroller>;
  return <Message>No preview for this file type.</Message>;
}
