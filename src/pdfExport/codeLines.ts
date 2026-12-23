// Code as colored pieces, line by line, from the same grammars and classes as the note editor.
import { highlightCode } from '@lezer/highlight';
import { codeHighlightStyle } from '../editor/extensions/codeHighlight.ts';
import { resolveCodeLanguage } from '../editor/extensions/codeLanguages.ts';

export interface CodePiece {
  text: string;
  /** `keyword`, `string`… (codeHighlight.css, without its `code-`); empty for plain text. */
  kind: string;
}

/** Null when the language is missing or unknown. */
export function codeLines(code: string, info: string): CodePiece[][] | null {
  const language = resolveCodeLanguage(info);
  if (!language) return null;
  const pieces: (CodePiece | null)[] = [];
  highlightCode(
    code,
    language.parser.parse(code),
    codeHighlightStyle,
    (text, classes) => pieces.push({ text, kind: classes.split(' ')[0].replace(/^code-/, '') }),
    () => pieces.push(null),
  );
  return pieces.reduce<CodePiece[][]>(
    (lines, piece) => (piece ? [...lines.slice(0, -1), [...lines[lines.length - 1], piece]] : [...lines, []]),
    [[]],
  );
}
