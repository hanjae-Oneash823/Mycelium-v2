/** Everything before the info string: quote/list prefix, then the fence itself. */
const OPENING_FENCE = /^(.*?(?:`{3,}|~{3,})[ \t]*)(\S*)/;

export interface FenceLanguage {
  /** Offsets of the language word within the line; equal when there is none. */
  from: number;
  to: number;
  name: string;
}

/** The language word of a code block's opening line (` ```js title=x ` → `js`). */
export function matchFenceLanguage(lineText: string): FenceLanguage | null {
  const match = OPENING_FENCE.exec(lineText);
  if (!match) return null;
  const from = match[1].length;
  return { from, to: from + match[2].length, name: match[2] };
}
