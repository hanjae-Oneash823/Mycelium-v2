// Building blocks for Typst source. Note text only ever goes in through these, so nothing in a note can
// act as Typst code.

/** Text as Typst markup that shows exactly that text (quotes still turn curly). */
export function escapeText(text: string): string {
  return text
    .replace(/[\\#$*_`<>@[\]~=+\-/]/g, '\\$&')
    // `1.` at the start of a line would begin a numbered list.
    .replace(/^(\s*\d+)\./gm, '$1\\.');
}

export function quoteString(text: string): string {
  const escaped = text.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\n').replace(/\r/g, '');
  return `"${escaped}"`;
}

const REGION_START = '\uE100';
const REGION_SPLIT = '\uE101';
const REGION_END = '\uE102';
const REGION_MARKS = new RegExp(`${REGION_START}([^${REGION_SPLIT}]*)${REGION_SPLIT}|${REGION_END}`, 'g');

/** Marks `source` as coming from one item of the note, so an error or an image can be traced back to it. */
export function region(id: string, source: string): string {
  return `${REGION_START}${id}${REGION_SPLIT}${source}${REGION_END}`;
}

export interface Region {
  id: string;
  from: number;
  to: number;
}

/** Private-use characters in the note itself would read as marks. */
export function dropMarks(text: string): string {
  return text.replace(/[\uE000\uE100-\uE102]/g, '');
}

/** Takes the marks out again, returning where each region ended up. Regions never nest. */
export function extractRegions(marked: string): { source: string; regions: Region[] } {
  const regions: Region[] = [];
  let source = '';
  let position = 0;
  let open: { id: string; from: number } | null = null;
  for (const match of marked.matchAll(REGION_MARKS)) {
    source += marked.slice(position, match.index);
    position = match.index + match[0].length;
    if (match[1] !== undefined) open = { id: match[1], from: source.length };
    else if (open) regions.push({ ...open, to: source.length });
  }
  return { source: source + marked.slice(position), regions };
}

export function regionAt(regions: readonly Region[], offsets: readonly number[]): string | null {
  return regions.find(({ from, to }) => offsets.some((offset) => offset >= from && offset < to))?.id ?? null;
}
