import { type MarkdownConfig, type MarkdownExtension, Table } from '@lezer/markdown';

const DELIMITER_ROW = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** GFM keeps *any* non-blank line after a table as another row, so typing
 *  under a table silently grows it. Here a line with no `|` ends the table
 *  and starts a normal paragraph instead. */
const endTableWithoutPipe: MarkdownConfig = {
  parseBlock: [
    {
      name: 'TableEnd',
      before: 'Table',
      endLeaf: (_cx, line, leaf) =>
        DELIMITER_ROW.test(leaf.content.split('\n')[1] ?? '') && !line.text.slice(line.basePos).includes('|'),
    },
  ],
};

/** Markdown table syntax for every editor that renders tables. */
export const TableSyntax: MarkdownExtension = [Table, endTableWithoutPipe];
