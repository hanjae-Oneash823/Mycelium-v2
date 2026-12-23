// The markdown a note can hold, as the editor reads it.
import { Autolink, parser, Strikethrough, TaskList, type MarkdownConfig } from '@lezer/markdown';
import type { SyntaxNode } from '@lezer/common';
import { HighlightSyntax } from '../editor/extensions/highlightSyntax.ts';
import { TableSyntax } from '../editor/extensions/tableSyntax.ts';

const OPEN_BRACKET = 91; // '['
const EXCLAMATION = 33; // '!'
/** Paths may hold spaces, which strict markdown refuses. */
export const IMAGE = /^!\[([^\]]*)\]\(([^)]+)\)/;
export const WIKILINK = /^\[\[([^\]|]+?)(?:\|([^\]]+?))?\]\]/;

const vaultSyntax: MarkdownConfig = {
  defineNodes: ['VaultImage', 'NoteLink'],
  // The editor shows both of these as ordinary lines.
  remove: ['SetextHeading', 'IndentedCode'],
  parseInline: [
    {
      name: 'VaultImage',
      before: 'Link',
      parse(cx, next, pos) {
        const match = next === EXCLAMATION ? IMAGE.exec(cx.slice(pos, cx.end)) : null;
        return match ? cx.addElement(cx.elt('VaultImage', pos, pos + match[0].length)) : -1;
      },
    },
    {
      name: 'NoteLink',
      before: 'Link',
      parse(cx, next, pos) {
        const match = next === OPEN_BRACKET ? WIKILINK.exec(cx.slice(pos, cx.end)) : null;
        return match ? cx.addElement(cx.elt('NoteLink', pos, pos + match[0].length)) : -1;
      },
    },
  ],
};

export const noteParser = parser.configure([Autolink, Strikethrough, TaskList, TableSyntax, HighlightSyntax, vaultSyntax]);

export function childNodes(node: SyntaxNode): SyntaxNode[] {
  const children: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) children.push(child);
  return children;
}

/** A table row's cells in column order; null where a cell is empty (the parser makes no node for it). */
export function rowCells(row: SyntaxNode): (SyntaxNode | null)[] {
  const children = childNodes(row);
  const slots: (SyntaxNode | null)[] = [];
  let current: SyntaxNode | null = null;
  for (const child of children) {
    if (child.name === 'TableDelimiter') {
      slots.push(current);
      current = null;
    } else current = child;
  }
  slots.push(current);
  const hasLeadingPipe = children[0]?.name === 'TableDelimiter';
  const hasTrailingPipe = children[children.length - 1]?.name === 'TableDelimiter';
  return slots.slice(hasLeadingPipe ? 1 : 0, hasTrailingPipe ? -1 : undefined);
}
