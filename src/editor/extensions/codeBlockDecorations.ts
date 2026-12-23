import type { EditorState, Line } from '@codemirror/state';
import { Decoration } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { matchFenceLanguage } from './codeFence';
import { CodeToolbarWidget } from './codeToolbarWidget';

interface DecoRange {
  from: number;
  to: number;
  deco: Decoration;
}

const HIDDEN = Decoration.replace({});
const MARK = Decoration.mark({ class: 'cm-md-mark' });

interface CodeBlockOptions {
  readOnly: boolean;
  /** Fences stay hidden wherever the cursor is. */
  isSyntaxHidden: boolean;
}

/** Draws a fenced block as a card. The fence lines shrink to the card's top and
 *  bottom padding, and show their text only while the caret is on them — not
 *  anywhere in the block, which would move the code under the pointer on click. */
export function codeBlockDecorations(node: SyntaxNode, state: EditorState, { readOnly, isSyntaxHidden }: CodeBlockOptions): DecoRange[] {
  const { doc, selection } = state;
  const [openMark, closeMark] = node.getChildren('CodeMark');
  if (!openMark) return [];
  const first = doc.lineAt(node.from);
  const last = doc.lineAt(node.to);
  const isCaretOn = (line: Line) => {
    const { empty, head } = selection.main;
    return !isSyntaxHidden && empty && head >= line.from && head <= line.to;
  };

  const out: DecoRange[] = [];
  for (let number = first.number; number <= last.number; number++) {
    const line = doc.line(number);
    const isOpening = number === first.number;
    const isClosing = closeMark !== undefined && number === last.number;
    // One decoration per line: CodeMirror doesn't reliably merge classes from several.
    const classes = ['cm-md-codeblock-line'];
    if (isOpening) classes.push('cm-md-codeblock-line-first');
    if (number === last.number) classes.push('cm-md-codeblock-line-last');
    // An unclosed fence is still being typed, so it stays visible.
    const isCollapsed = closeMark !== undefined && (isOpening || isClosing) && !isCaretOn(line);
    if (isCollapsed) classes.push('cm-md-codeblock-fence');
    const isCode = !isOpening && !isClosing;
    const attributes: Record<string, string> = isCode ? { 'data-line-number': String(number - first.number) } : {};
    out.push({ from: line.from, to: line.from, deco: Decoration.line({ class: classes.join(' '), attributes }) });

    if (isCode) continue;
    const from = isOpening ? openMark.from : closeMark?.from ?? line.to;
    const to = isCollapsed ? line.to : isOpening ? openMark.to : closeMark?.to ?? line.to;
    if (from < to) out.push({ from, to, deco: isCollapsed ? HIDDEN : MARK });
  }

  // An idle canvas card is for dragging and opening, so it gets no controls.
  if (readOnly || !isSyntaxHidden) {
    const language = matchFenceLanguage(first.text)?.name ?? '';
    out.push({ from: first.to, to: first.to, deco: Decoration.widget({ widget: new CodeToolbarWidget(language, readOnly), side: 1 }) });
  }
  return out;
}
