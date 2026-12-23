import { type Language, StreamLanguage, type StreamParser } from '@codemirror/language';
import { javascriptLanguage, jsxLanguage, tsxLanguage, typescriptLanguage } from '@codemirror/lang-javascript';
import { pythonLanguage } from '@codemirror/lang-python';
import { cssLanguage } from '@codemirror/lang-css';
import { jsonLanguage } from '@codemirror/lang-json';
import { rustLanguage } from '@codemirror/lang-rust';
import { c, cpp, csharp, java, kotlin } from '@codemirror/legacy-modes/mode/clike';
import { diff } from '@codemirror/legacy-modes/mode/diff';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
import { go } from '@codemirror/legacy-modes/mode/go';
import { julia } from '@codemirror/legacy-modes/mode/julia';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { octave } from '@codemirror/legacy-modes/mode/octave';
import { r } from '@codemirror/legacy-modes/mode/r';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { standardSQL } from '@codemirror/legacy-modes/mode/sql';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { swift } from '@codemirror/legacy-modes/mode/swift';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { html, xml } from '@codemirror/legacy-modes/mode/xml';
import { yaml } from '@codemirror/legacy-modes/mode/yaml';

interface CodeLanguage {
  label: string;
  /** Accepted info strings; the first is what the language menu writes. */
  aliases: readonly [string, ...string[]];
  language: Language;
}

const legacy = (mode: StreamParser<unknown>): Language => StreamLanguage.define(mode);

/** In menu order. */
export const CODE_LANGUAGES: readonly CodeLanguage[] = [
  { label: 'Bash', aliases: ['bash', 'sh', 'shell', 'zsh'], language: legacy(shell) },
  { label: 'C', aliases: ['c', 'h'], language: legacy(c) },
  { label: 'C#', aliases: ['csharp', 'cs', 'c#'], language: legacy(csharp) },
  { label: 'C++', aliases: ['cpp', 'c++', 'cc', 'hpp'], language: legacy(cpp) },
  { label: 'CSS', aliases: ['css'], language: cssLanguage },
  { label: 'Diff', aliases: ['diff', 'patch'], language: legacy(diff) },
  { label: 'Dockerfile', aliases: ['dockerfile', 'docker'], language: legacy(dockerFile) },
  { label: 'Go', aliases: ['go', 'golang'], language: legacy(go) },
  { label: 'HTML', aliases: ['html'], language: legacy(html) },
  { label: 'Java', aliases: ['java'], language: legacy(java) },
  { label: 'JavaScript', aliases: ['js', 'javascript'], language: javascriptLanguage },
  { label: 'JSON', aliases: ['json'], language: jsonLanguage },
  { label: 'JSX', aliases: ['jsx'], language: jsxLanguage },
  { label: 'Julia', aliases: ['julia', 'jl'], language: legacy(julia) },
  { label: 'Kotlin', aliases: ['kotlin', 'kt'], language: legacy(kotlin) },
  { label: 'LaTeX', aliases: ['latex', 'tex'], language: legacy(stex) },
  { label: 'Lua', aliases: ['lua'], language: legacy(lua) },
  { label: 'MATLAB', aliases: ['matlab', 'octave'], language: legacy(octave) },
  { label: 'Python', aliases: ['python', 'py'], language: pythonLanguage },
  { label: 'R', aliases: ['r'], language: legacy(r) },
  { label: 'Ruby', aliases: ['ruby', 'rb'], language: legacy(ruby) },
  { label: 'Rust', aliases: ['rust', 'rs'], language: rustLanguage },
  { label: 'SQL', aliases: ['sql'], language: legacy(standardSQL) },
  { label: 'Swift', aliases: ['swift'], language: legacy(swift) },
  { label: 'TOML', aliases: ['toml'], language: legacy(toml) },
  { label: 'TSX', aliases: ['tsx'], language: tsxLanguage },
  { label: 'TypeScript', aliases: ['ts', 'typescript'], language: typescriptLanguage },
  { label: 'XML', aliases: ['xml', 'svg'], language: legacy(xml) },
  { label: 'YAML', aliases: ['yaml', 'yml'], language: legacy(yaml) },
];

const BY_ALIAS: ReadonlyMap<string, CodeLanguage> = new Map(
  CODE_LANGUAGES.flatMap((entry) => entry.aliases.map((alias) => [alias, entry] as const)),
);

export function findCodeLanguage(info: string): CodeLanguage | null {
  return BY_ALIAS.get(info.trim().toLowerCase()) ?? null;
}

/** Maps a fenced code block's info string (the `js` in ` ```js `) to a
 *  language grammar for nested-parse syntax highlighting. Passed as
 *  `markdown()`'s `codeLanguages` option — an unrecognized or absent info
 *  string returns null, and the block just stays plain, unhighlighted text. */
export function resolveCodeLanguage(info: string): Language | null {
  return findCodeLanguage(info)?.language ?? null;
}
