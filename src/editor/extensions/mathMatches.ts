// `$$...$$` may span multiple lines, so it's found once over the whole
// document text rather than line-by-line like the other widget plugins —
// there's no syntax-tree node for math to lean on instead (unlike
// links/images, @lezer/markdown has no built-in TeX extension). Matched
// first so inlineMathRanges below can skip anything a block match already
// claimed (`$$x$$` would otherwise also look like two back-to-back empty
// `$$` inline matches).
const BLOCK_MATH_PATTERN = /\$\$([\s\S]*?)\$\$/g;

// The no-leading/trailing-whitespace requirement on the content
// (`(?!\s)`/`(?<!\s)`) is what keeps ordinary prose like "$5 and $10" from
// being misread as math — the second `$` there is preceded by a space, so
// it can never close a match, and the whole line is left as plain text
// rather than guessing.
const INLINE_MATH_PATTERN = /\$(?!\s|\$)([^$\n]+?)(?<!\s)\$/g;

export interface MathMatch {
  from: number;
  to: number;
  tex: string;
  display: boolean;
}

export function findBlockMatches(text: string): MathMatch[] {
  const matches: MathMatch[] = [];
  for (const match of text.matchAll(BLOCK_MATH_PATTERN)) {
    const from = match.index ?? 0;
    matches.push({ from, to: from + match[0].length, tex: match[1].trim(), display: true });
  }
  return matches;
}

export function findInlineMatches(text: string, blocks: MathMatch[]): MathMatch[] {
  const matches: MathMatch[] = [];
  for (const match of text.matchAll(INLINE_MATH_PATTERN)) {
    const from = match.index ?? 0;
    const to = from + match[0].length;
    if (blocks.some((block) => from < block.to && to > block.from)) continue;
    matches.push({ from, to, tex: match[1].trim(), display: false });
  }
  return matches;
}
