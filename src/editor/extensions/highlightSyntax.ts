import type { MarkdownConfig } from '@lezer/markdown';

const EQUALS = 61;
const HIGHLIGHT_DELIMITER = { resolve: 'Highlight', mark: 'HighlightMark' };

/** `==highlighted==`, the Obsidian convention — same shape as GFM's `~~` parser.
 *  Marks must touch the text they wrap, so `a == b` stays plain. */
export const HighlightSyntax: MarkdownConfig = {
  defineNodes: ['Highlight', 'HighlightMark'],
  parseInline: [
    {
      name: 'Highlight',
      parse(cx, next, pos) {
        if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS || cx.slice(pos - 1, pos) === '=') return -1;
        const canOpen = !/^\s?$/.test(cx.slice(pos + 2, pos + 3));
        const canClose = !/^\s?$/.test(cx.slice(pos - 1, pos));
        return cx.addDelimiter(HIGHLIGHT_DELIMITER, pos, pos + 2, canOpen, canClose);
      },
      after: 'Emphasis',
    },
  ],
};
