import { useEffect, useRef, useState } from 'react';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { Compartment, EditorState, Transaction } from '@codemirror/state';
import { drawSelection, EditorView, keymap } from '@codemirror/view';
import { createHideSyntaxPlugin } from '../editor/extensions/hideSyntaxPlugin';
import { HighlightSyntax } from '../editor/extensions/highlightSyntax';
import { createLinkChipPlugin } from '../editor/extensions/linkChipWidget';
import { createListEditingKeymap } from '../editor/extensions/listEditing';
import { markdownStyles } from '../editor/extensions/theme';
import { createWikilinkAutocomplete } from '../editor/extensions/wikilinkAutocomplete';
import { searchHighlight, setSearchWords } from './searchHighlight';

interface CardTextEditorProps {
  vaultRoot: string;
  /** CodeMirror mounts once per card instance and reports changes out via
   *  `onChange`. A later `value` is only taken in while the card isn't being
   *  edited (a board undo), so it can never overwrite typing. */
  value: string;
  onChange: (value: string) => void;
  onNavigate: (path: string) => void;
  readOnly: boolean;
  autoFocus?: boolean;
  /** False makes the whole editor inert — unfocusable, unselectable, and
   *  transparent to the pointer — so the card around it (not its text) takes
   *  every click and drag. Flipping to true focuses the editor. */
  isEditable: boolean;
  /** Words from the board's search box; every occurrence in the text is marked. */
  highlightWords: readonly string[];
}

/** A card's inline markdown mini-editor — deliberately not the full
 *  `markdownSetup` bundle (`src/editor/extensions/markdownSetup.ts`): a
 *  small card has no use for tables, TeX, heading folds, or image widgets.
 *  Shares the note editor's live preview (bold, italic, highlight, lists,
 *  checkboxes), list keys, wikilink chips and `[[` autocomplete. */
export function CardTextEditor({ vaultRoot, value, onChange, onNavigate, readOnly, autoFocus, isEditable, highlightWords }: CardTextEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const highlightWordsRef = useRef(highlightWords);
  highlightWordsRef.current = highlightWords;
  const [preview] = useState(() => new Compartment());
  // Raw marks show at the cursor only while editing; an idle card is fully rendered.
  const previewExtension = () => createHideSyntaxPlugin(readOnly, readOnly || !isEditable);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        history(),
        // Without this, the mini editor has no visible cursor at all — the
        // main Editor.tsx gets one implicitly by pulling in the same
        // extension via markdownSetup.ts; this editor's smaller, hand-picked
        // extension list needs it added explicitly.
        drawSelection(),
        searchHighlight,
        EditorState.allowMultipleSelections.of(true),
        EditorView.lineWrapping,
        EditorView.editable.of(!readOnly),
        EditorState.readOnly.of(readOnly),
        createListEditingKeymap(),
        markdown({ extensions: [HighlightSyntax] }),
        preview.of(previewExtension()),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        createLinkChipPlugin(vaultRoot, onNavigate, readOnly),
        ...(readOnly ? [] : [createWikilinkAutocomplete(vaultRoot)]),
        EditorView.updateListener.of((update) => {
          const isFromBoard = update.transactions.some((transaction) => transaction.annotation(Transaction.remote));
          if (update.docChanged && !isFromBoard) onChangeRef.current(update.state.doc.toString());
        }),
        EditorView.theme({
          // Lists sit flush with the text and nest in small steps: a card is too narrow for the note indents.
          '&': { fontSize: 'var(--font-size-md)', '--space-list-indent-base': '0px', '--space-list-indent': '14px' },
          // CodeMirror's default focus outline would cut through a title above; the card's border shows focus.
          '&.cm-focused': { outline: 'none' },
          // Never scroll: the card sizes itself to the text, and letting the
          // scroller show bars (as the cursor/selection layers briefly
          // overflow it on focus) makes the card jump taller for a moment.
          '.cm-scroller': { fontFamily: 'var(--font-family)', overflow: 'hidden' },
          // Symmetric padding, and CodeMirror's own lopsided per-line inset
          // (0 2px 0 6px) zeroed — otherwise text sits off-center in the card.
          '.cm-content': { padding: '18px 22px', caretColor: 'var(--accent-caret)' },
          '.cm-line': { padding: '0' },
          ...markdownStyles,
          '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent-caret)', borderLeftWidth: '1.5px' },
        }),
      ],
    });

    const view = new EditorView({ state, parent: container });
    viewRef.current = view;
    if (highlightWordsRef.current.length > 0) view.dispatch({ effects: setSearchWords.of(highlightWordsRef.current) });
    if (autoFocus) view.focus();

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Intentionally excludes `value`/`autoFocus`/`onNavigate` — see the
    // mount-once doc comment above; only vaultRoot/readOnly changing
    // warrants a fresh instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultRoot, readOnly]);

  // A new search (words joined, so an unchanged search isn't a change) marks the text anew.
  const highlightKey = highlightWords.join(' ');
  useEffect(() => {
    viewRef.current?.dispatch({ effects: setSearchWords.of(highlightWordsRef.current) });
  }, [highlightKey]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: preview.reconfigure(previewExtension()) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditable, readOnly]);

  // Takes in text the board changed itself (undo/redo).
  useEffect(() => {
    const view = viewRef.current;
    if (!view || isEditable || view.state.doc.toString() === value) return;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
      annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
    });
  }, [value, isEditable]);

  // Entering edit mode (a click on the card) hands the caret to the editor,
  // at the end of the text. Runs after the render that clears `inert`.
  useEffect(() => {
    const view = viewRef.current;
    if (!isEditable || !view) return;
    view.focus();
    view.dispatch({ selection: { anchor: view.state.doc.length } });
  }, [isEditable]);

  return (
    <div
      ref={containerRef}
      inert={!isEditable}
      className="w-full"
      // A drag started here must not also start the card's own drag (its
      // handler lives on the card's header bar, not the body) — CodeMirror
      // needs ordinary pointer events for text selection/cursor placement.
      onPointerDown={(event) => {
        if (isEditable) event.stopPropagation();
      }}
    />
  );
}
