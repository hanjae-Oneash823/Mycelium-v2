// Where a `[[path#locator]]` citation points inside its file. The index writes
// `p.3` for a PDF page and `Heading › Sub` for a note section (src/rag/chunker.ts);
// agents also write `page=3`, `p3`, or just the last heading, so both are read leniently.
// Pure, so `citationTarget.check.ts` runs under plain node.

const PAGE = /^p(?:age)?\s*[.=]?\s*(\d+)$/i;
const HEADING = /^(#{1,6})[ \t]+(.+?)[ \t#]*$/;
const FENCE = /^\s*(```|~~~)/;
const PATH_SEPARATOR = /\s*›\s*/;

/** The 1-based page a PDF locator names, or null. */
export function pdfPage(locator: string): number | null {
  const match = PAGE.exec(locator.trim());
  const page = match ? Number(match[1]) : NaN;
  return page >= 1 ? page : null;
}

interface Heading {
  level: number;
  text: string;
  /** Offset of the heading line's start. */
  start: number;
}

function headingsOf(text: string): Heading[] {
  const headings: Heading[] = [];
  let offset = 0;
  let isInFence = false;
  for (const line of text.split('\n')) {
    if (FENCE.test(line)) isInFence = !isInFence;
    const match = isInFence ? null : HEADING.exec(line);
    if (match) headings.push({ level: match[1].length, text: match[2].trim(), start: offset });
    offset += line.length + 1;
  }
  return headings;
}

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

/** The section a heading locator names: from its heading line up to the next heading at its level or above.
 *  The full `A › B` path is matched in order; failing that, the last heading alone. */
export function noteSection(text: string, locator: string): { start: number; text: string } | null {
  const path = locator.split(PATH_SEPARATOR).map((part) => part.trim()).filter(Boolean);
  if (path.length === 0) return null;
  const headings = headingsOf(text);
  let index = -1;
  let matched = 0;
  for (let i = 0; i < headings.length && matched < path.length; i++) {
    if (same(headings[i].text, path[matched])) {
      matched += 1;
      index = i;
    }
  }
  if (matched < path.length) index = headings.findIndex((heading) => same(heading.text, path[path.length - 1]));
  if (index === -1) return null;
  const heading = headings[index];
  const end = headings.slice(index + 1).find((next) => next.level <= heading.level)?.start ?? text.length;
  return { start: heading.start, text: text.slice(heading.start, end).trimEnd() };
}

const CANVAS_TARGET = /^(card|group):(.+)$/;

/** The card or group a canvas locator (`card:<id>`, `group:<id>`) names, or null. */
export function canvasTarget(locator: string): { kind: 'card' | 'group'; id: string } | null {
  const match = CANVAS_TARGET.exec(locator.trim());
  return match ? { kind: match[1] as 'card' | 'group', id: match[2] } : null;
}
