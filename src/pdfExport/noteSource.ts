// Gets a note's text ready for the markdown parser, so the PDF shows what the editor shows: the editor
// styles line by line, where strict markdown would fold neighboring lines together.
import { findBlockMatches, findInlineMatches } from '../editor/extensions/mathMatches.ts';
import { isListItemLine } from '../editor/extensions/listEditing.ts';

/** Stands in for every character of an equation, so markdown never sees the `_` and `*` inside it. */
export const MATH_FILLER = '\uE000';

const FRONTMATTER = /^---\n(?:[\w-]+:.*\n|\s+.*\n|- .*\n)+---(?:\n|$)/;
const QUOTE_MARKER = /^\s{0,3}(?:>\s?)+/;
const FENCE = /^\s*(`{3,}|~{3,})/;
const CALLOUT_START = /^>\s?\[![a-zA-Z]+\]/;

/** Fence or null, for each line: whether it is code (its fences included). */
function codeLines(lines: readonly string[]): boolean[] {
  let fence: string | null = null;
  return lines.map((line) => {
    const mark = FENCE.exec(line.replace(QUOTE_MARKER, ''))?.[1];
    if (fence === null) {
      fence = mark ?? null;
      return mark !== undefined;
    }
    if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
    return true;
  });
}

/** Adds the blank lines strict markdown needs to end a list or quote where the editor does. */
export function separateBlocks(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').replace(FRONTMATTER, '').split('\n');
  const isCode = codeLines(lines);
  let isInList = false;
  let isInMath = false;
  const output: string[] = [];
  lines.forEach((line, index) => {
    const previous = lines[index - 1] ?? '';
    const isInside = isCode[index] || isInMath;
    if (!isCode[index] && (line.match(/\$\$/g)?.length ?? 0) % 2 === 1) isInMath = !isInMath;
    if (!isInside && line.trim() !== '' && previous.trim() !== '') {
      const leavesList = isInList && !isListItemLine(line) && !/^\s/.test(line);
      const leavesQuote = previous.startsWith('>') && !line.startsWith('>') && !isCode[index - 1];
      const startsCallout = previous.startsWith('>') && CALLOUT_START.test(line);
      if (leavesList || leavesQuote || startsCallout) output.push('');
    }
    if (!isInside && line.trim() !== '') isInList = isListItemLine(line) || (isInList && /^\s/.test(line));
    output.push(line);
  });
  return output.join('\n');
}

export interface MathSpan {
  from: number;
  to: number;
  tex: string;
  display: boolean;
}

const blank = (length: number) => ' '.repeat(length);

/** Finds the equations and covers them with filler of the same length. */
export function maskMath(text: string): { masked: string; math: MathSpan[] } {
  const lines = text.split('\n');
  const isCode = codeLines(lines);
  const withoutCode = lines
    .map((line, index) => (isCode[index] ? blank(line.length) : line.replace(/(`+)(?!`).*?[^`]\1(?!`)/g, (code) => blank(code.length))))
    .join('\n');
  const blocks = findBlockMatches(withoutCode);
  const math = [...blocks, ...findInlineMatches(withoutCode, blocks)]
    .filter(({ tex }) => tex !== '')
    .sort((a, b) => a.from - b.from)
    // An equation inside a quote carries the quote's marks on each of its lines.
    .map((span) => ({ ...span, tex: span.tex.replace(/\n\s{0,3}(?:>\s?)+/g, '\n') }));

  let position = 0;
  const parts: string[] = [];
  for (const { from, to } of math) {
    parts.push(text.slice(position, from), MATH_FILLER.repeat(to - from));
    position = to;
  }
  parts.push(text.slice(position));
  return { masked: parts.join(''), math };
}
