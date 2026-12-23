// Turns a note's markdown into Typst source.
import type { SyntaxNode } from '@lezer/common';
import { tex2typst } from 'tex2typst';
import { parseAlt } from '../editor/extensions/imageAlt.ts';
import { numberHeadings } from '../editor/extensions/headingNumbers.ts';
import { HEADING_LEVEL } from '../editor/extensions/markdownHeadingUtils.ts';
import { delimiterAligns } from '../ui/tableFormat.ts';
import { codeLines } from './codeLines.ts';
import { childNodes, IMAGE, noteParser, rowCells, WIKILINK } from './noteParser.ts';
import { maskMath, MATH_FILLER, separateBlocks, type MathSpan } from './noteSource.ts';
import type { PageLayout } from './pageLayout.ts';
import { typstTemplate, type ExportLook } from './typstTemplate.ts';
import { dropMarks, escapeText, extractRegions, quoteString, region, type Region } from './typstText.ts';

export interface NoteImage {
  /** Its name in the Typst source, and its region's id. */
  id: string;
  /** Same across exports of the note, for remembering its size. */
  key: string;
  url: string;
  caption: string;
  /** The `|width` written in the note, in screen pixels. */
  widthPx: number | null;
}

export interface TypstNote {
  source: string;
  regions: Region[];
  images: NoteImage[];
  hasCode: boolean;
}

export interface ConvertOptions {
  title: string;
  sections: readonly { name: string | null; text: string }[];
  page: PageLayout;
  look: ExportLook;
  hasHeadingNumbers: boolean;
  /** Percent of the text width, and whether it was picked by hand. */
  widthOf: (image: NoteImage) => { percent: number; isFixed: boolean };
  /** Regions that failed to compile: shown as their source instead. */
  failed: ReadonlySet<string>;
}

type Place = 'page' | 'nested' | 'cell';

interface Context {
  source: string;
  math: ReadonlyMap<number, MathSpan>;
  options: ConvertOptions;
  numbers: ReadonlyMap<number, string>;
  /** Shared by all sections, so ids never repeat. */
  images: NoteImage[];
  equations: { count: number };
  code: { count: number };
}

type Shared = Pick<Context, 'images' | 'equations' | 'code'>;

/** Longer than this, a block may split across pages. */
const WHOLE_CODE_LINES = 24;
const WHOLE_TABLE_ROWS = 10;
const WHOLE_QUOTE_LINES = 14;
const CODE_TAB = '  ';
/** In two columns, a table this wide spans both, unless it's too long to stay on one page. */
const WIDE_TABLE_CHARS = 60;
const WIDE_TABLE_MAX_ROWS = 24;
/** An image wider than half the page spans both columns. */
const COLUMN_PERCENT = 50;

const SAFE_URL = /^(https?:|mailto:)/i;
const HIDDEN = new Set([
  'HeaderMark', 'EmphasisMark', 'CodeMark', 'CodeInfo', 'LinkMark', 'LinkTitle', 'QuoteMark', 'ListMark', 'TaskMarker',
  'StrikethroughMark', 'HighlightMark', 'Comment', 'CommentBlock', 'ProcessingInstruction', 'ProcessingInstructionBlock', 'LinkReference',
]);
const CALLOUT = /^\[!(note|tip|warning|danger|info)\][ \t]*(.*)$/i;

function emitMath(span: MathSpan, context: Context): string {
  const id = `math-${context.equations.count++}`;
  const asSource = `#raw(${quoteString(span.tex)});`;
  if (context.options.failed.has(id)) return region(id, asSource);
  try {
    const math = `eval(${quoteString(tex2typst(span.tex))}, mode: "math")`;
    return region(id, `#math.equation(block: ${span.display}, ${math});`);
  } catch {
    // TeX the converter can't read. Marked, so the export can say so.
    return region(`${id}!`, asSource);
  }
}

/** Plain text, with the equations hidden in it put back. A line break is a new line, as in the editor. */
function emitText(from: number, to: number, context: Context, place: Place): string {
  const newline = place === 'page' ? '\n\n' : ' \\\n';
  const escaped = (text: string) => escapeText(text).replace(/[ \t]*\n[ \t]*/g, () => newline);
  let output = '';
  let position = from;
  for (let index = context.source.indexOf(MATH_FILLER, from); index !== -1 && index < to; index = context.source.indexOf(MATH_FILLER, position)) {
    const span = context.math.get(index);
    if (!span) break;
    output += escaped(context.source.slice(position, index)) + emitMath(span, context);
    position = span.to;
  }
  return output + escaped(context.source.slice(position, to));
}

/** Everything between `from` and `to` in `node`, formatting included. */
function emitInline(node: SyntaxNode, context: Context, place: Place, from = node.from, to = node.to): string {
  let output = '';
  let position = from;
  for (const child of childNodes(node)) {
    if (child.from < from || child.to > to) continue;
    output += emitText(position, child.from, context, place) + emitInlineNode(child, context, place);
    position = child.to;
    // The space after `>` on a quote's continued lines.
    if (child.name === 'QuoteMark' && context.source[position] === ' ') position++;
  }
  return output + emitText(position, to, context, place);
}

function emitLink(node: SyntaxNode, context: Context, place: Place): string {
  const url = node.getChild('URL');
  const marks = node.getChildren('LinkMark');
  // `[text][ref]` and the like stay as typed, as in the editor.
  if (!url || marks.length < 2) return emitText(node.from, node.to, context, place);
  const target = context.source.slice(url.from, url.to);
  const label = node.name === 'Autolink' ? escapeText(target) : emitInline(node, context, place, marks[0].to, marks[1].from);
  return SAFE_URL.test(target) ? `#link(${quoteString(target)})[${label}];` : label;
}

function wikilinkLabel(text: string): string {
  const [, target, alias] = WIKILINK.exec(text) ?? [];
  if (alias) return alias;
  const [path, ...heading] = (target ?? text).split('#');
  const name = path.replace(/^.*\//, '').replace(/\.md$/i, '');
  return [name, ...heading].filter(Boolean).join(' › ');
}

function emitImage(node: SyntaxNode, context: Context, place: Place): string {
  const { options, images } = context;
  const [, rawAlt = '', url = ''] = IMAGE.exec(context.source.slice(node.from, node.to)) ?? [];
  const { alt: caption, width: widthPx } = parseAlt(rawAlt);
  const id = `image-${images.length}`;
  const repeat = images.filter((image) => image.url === url).length;
  const image: NoteImage = { id, key: `${url}#${repeat}`, url, caption, widthPx };
  images.push(image);
  if (options.failed.has(id)) return region(id, `#missing[\\[image not shown: ${escapeText(caption || url)}\\]];`);

  const { percent, isFixed } = options.widthOf(image);
  const picture = `width => image(${quoteString(id)}, width: width, alt: ${quoteString(caption || 'image')})`;
  if (place === 'cell') return region(id, `#box((${picture})(100%));`);
  const isWide = place === 'page' && options.page.columns === 2 && percent > COLUMN_PERCENT;
  const settings = [
    caption ? `caption: [${escapeText(caption)}]` : null,
    // A size picked by hand stays. Right after a heading, the mark would come between the two.
    `movable: ${place === 'page' && !isWide && !isFixed && !followsHeading(node)}`,
    `wide: ${isWide}`,
  ].filter(Boolean).join(', ');
  return region(id, `#fig(${quoteString(id)}, ${picture}, ${percent}%, ${settings});`);
}

/** Whether the image opens the block right after a heading, which must not be left behind on the page before. */
function followsHeading(node: SyntaxNode): boolean {
  let block = node;
  while (block.parent && block.parent.name !== 'Document') {
    if (block.from !== block.parent.from) return false;
    block = block.parent;
  }
  return block.prevSibling !== null && block.prevSibling.name in HEADING_LEVEL;
}

function emitInlineNode(node: SyntaxNode, context: Context, place: Place): string {
  const text = () => context.source.slice(node.from, node.to);
  switch (node.name) {
    case 'StrongEmphasis':
      return `#strong[${emitInline(node, context, place)}];`;
    case 'Emphasis':
      return `#emph[${emitInline(node, context, place)}];`;
    case 'Strikethrough':
      return `#strike[${emitInline(node, context, place)}];`;
    case 'Highlight':
      return `#highlight(fill: rgb("#fff2a8"))[${emitInline(node, context, place)}];`;
    case 'InlineCode': {
      const [open, close] = node.getChildren('CodeMark');
      const code = context.source.slice(open?.to ?? node.from, close?.from ?? node.to);
      return `#text(0.88em, raw(${quoteString(code.replace(/\n/g, ' '))}));`;
    }
    case 'VaultImage':
      return emitImage(node, context, place);
    case 'NoteLink':
      return escapeText(wikilinkLabel(text()));
    case 'Link':
    case 'Autolink':
      return emitLink(node, context, place);
    case 'URL': {
      const url = /^www\./i.test(text()) ? `https://${text()}` : text();
      return SAFE_URL.test(url) ? `#link(${quoteString(url)})[${escapeText(text())}];` : escapeText(text());
    }
    case 'Escape':
      // Always escaped again: `1986\.` must not come out as the start of a list.
      return text();
    case 'HardBreak':
      return ' \\\n';
    case 'HTMLTag':
      return /^<br\s*\/?>$/i.test(text()) ? ' \\\n' : escapeText(text());
    default:
      return HIDDEN.has(node.name) ? '' : emitInline(node, context, place);
  }
}

interface ListEntry {
  /** Null for an ordinary item. */
  isDone: boolean | null;
  body: string;
}

function emitListItem(node: SyntaxNode, context: Context): ListEntry {
  const task = node.getChild('Task');
  const marker = task?.getChild('TaskMarker');
  const blocks = childNodes(node).filter((child) => child.name !== 'ListMark').map((child) => {
    if (child !== task && child.name !== 'Task') return emitBlock(child, context, 'nested');
    return emitInline(child, context, 'nested', marker ? marker.to + 1 : child.from);
  });
  const isDone = marker ? context.source.slice(marker.from, marker.to) !== '[ ]' : null;
  return { isDone, body: blocks.filter(Boolean).join('\n') };
}

/** Tasks and ordinary items can share a list; each run of a kind is drawn together. */
function emitList(node: SyntaxNode, context: Context): string {
  const items = node.getChildren('ListItem');
  const entries = items.map((item) => emitListItem(item, context));
  const isOrdered = node.name === 'OrderedList';
  const firstMark = items[0]?.getChild('ListMark');
  const start = firstMark ? Number.parseInt(context.source.slice(firstMark.from, firstMark.to), 10) : 1;
  const runs = entries.reduce<{ from: number; entries: ListEntry[] }[]>((all, entry, index) => {
    const last = all[all.length - 1];
    if (last && (last.entries[0].isDone === null) === (entry.isDone === null)) {
      return [...all.slice(0, -1), { ...last, entries: [...last.entries, entry] }];
    }
    return [...all, { from: index, entries: [entry] }];
  }, []);
  return runs.map(({ from, entries: run }) => {
    if (run[0].isDone !== null) return `#tasks(${run.map(({ isDone, body }) => `(${isDone}, [${body}])`).join(', ')});`;
    const bodies = run.map(({ body }) => `[${body}]`).join(', ');
    return isOrdered ? `#enum(start: ${start + from}, ${bodies});` : `#list(${bodies});`;
  }).join('\n');
}

function emitTable(node: SyntaxNode, context: Context, place: Place): string {
  const header = node.getChild('TableHeader');
  if (!header) return '';
  const headerCells = rowCells(header);
  const rows = node.getChildren('TableRow').map(rowCells);
  const delimiter = node.getChildren('TableDelimiter')[0];
  const aligns = delimiter ? delimiterAligns(context.source.slice(delimiter.from, delimiter.to)) : [];
  const emitCell = (cell: SyntaxNode | null | undefined) => `[${cell ? emitInline(cell, context, 'cell') : ''}]`;
  const width = (row: readonly (SyntaxNode | null)[]) => row.reduce((sum, cell) => sum + (cell ? cell.to - cell.from : 0), 0);
  const isWide = place === 'page' && context.options.page.columns === 2 && rows.length <= WIDE_TABLE_MAX_ROWS
    && Math.max(...[headerCells, ...rows].map(width)) > WIDE_TABLE_CHARS;
  // Rows are cut or filled to the header's length, as in the editor.
  const body = rows.map((row) => headerCells.map((_, column) => emitCell(row[column])).join(', '));
  const parts = [
    `columns: ${headerCells.length}`,
    `align: (${headerCells.map((_, column) => `${aligns[column] ?? 'left'},`).join(' ')})`,
    `header: (${headerCells.map((cell) => `${emitCell(cell)},`).join(' ')})`,
    `whole: ${rows.length <= WHOLE_TABLE_ROWS}`,
    `wide: ${isWide}`,
    ...body,
  ];
  return `#tbl(${parts.join(',\n  ')});`;
}

function emitCode(node: SyntaxNode, context: Context): string {
  context.code.count++;
  // Lines as Typst counts them, so its line numbers match the colored lines.
  const code = node.getChildren('CodeText').map((part) => context.source.slice(part.from, part.to)).join('')
    .replace(/\r\n?|[\v\f\u0085\u2028\u2029]/g, '\n')
    .replace(/\t/g, CODE_TAB);
  const info = node.getChild('CodeInfo');
  const language = info ? context.source.slice(info.from, info.to).split(/\s/, 1)[0] : '';
  const isWhole = code.split('\n').length <= WHOLE_CODE_LINES;
  const lines = codeLines(code, language)?.map((line) => `(${line.map(({ text, kind }) => `(${quoteString(kind)}, ${quoteString(text)}),`).join(' ')})`);
  return `#code(${quoteString(code)}, lines: ${lines ? `(${lines.join(', ')},)` : 'none'}, whole: ${isWhole});`;
}

function emitQuote(node: SyntaxNode, context: Context): string {
  const lineCount = context.source.slice(node.from, node.to).split('\n').length;
  const blocks = childNodes(node).filter((child) => child.name !== 'QuoteMark');
  const first = blocks[0];
  const lineEnd = first ? context.source.indexOf('\n', first.from) : -1;
  const firstLineEnd = first ? (lineEnd === -1 ? first.to : Math.min(lineEnd, first.to)) : 0;
  const callout = first?.name === 'Paragraph' ? CALLOUT.exec(context.source.slice(first.from, firstLineEnd)) : null;
  const whole = `whole: ${lineCount <= WHOLE_QUOTE_LINES}`;
  if (!callout || !first) return `#quoted(${whole}, [${blocks.map((block) => emitBlock(block, context, 'nested')).join('\n\n')}]);`;

  const [, type, title] = callout;
  const heading = title.trim()
    ? emitInline(first, context, 'nested', firstLineEnd - title.length, firstLineEnd)
    : type[0].toUpperCase() + type.slice(1).toLowerCase();
  const rest = firstLineEnd < first.to ? [emitInline(first, context, 'nested', firstLineEnd + 1)] : [];
  const body = [...rest, ...blocks.slice(1).map((block) => emitBlock(block, context, 'nested'))];
  return `#quoted(${whole}, heading: [${heading}], [${body.join('\n\n')}]);`;
}

function emitBlock(node: SyntaxNode, context: Context, place: Place): string {
  const level = HEADING_LEVEL[node.name];
  if (level !== undefined) {
    const mark = node.getChild('HeaderMark');
    const number = context.numbers.get(node.from);
    const label = number ? `${number}#h(0.6em);` : '';
    return `#heading(level: ${level})[${label}${emitInline(node, context, 'cell', mark ? mark.to : node.from).trim()}];`;
  }
  switch (node.name) {
    case 'BulletList':
    case 'OrderedList':
      return emitList(node, context);
    case 'Table':
      return emitTable(node, context, place);
    case 'FencedCode':
      return emitCode(node, context);
    case 'Blockquote':
      return emitQuote(node, context);
    case 'HorizontalRule':
      return '#line(length: 100%, stroke: 0.4pt + luma(150));';
    case 'HTMLBlock':
      return emitText(node.from, node.to, context, place);
    default:
      return HIDDEN.has(node.name) ? '' : emitInline(node, context, place).trim();
  }
}

function emitSection(text: string, options: ConvertOptions, shared: Shared): string {
  const { masked, math } = maskMath(separateBlocks(dropMarks(text)));
  const blocks = childNodes(noteParser.parse(masked).topNode);
  const headings = blocks.filter((block) => block.name in HEADING_LEVEL);
  const labels = options.hasHeadingNumbers ? numberHeadings(headings.map((block) => HEADING_LEVEL[block.name])) : [];
  const context: Context = {
    ...shared,
    source: masked,
    math: new Map(math.map((span) => [span.from, span])),
    options,
    numbers: new Map(labels.map((label, index) => [headings[index].from, label])),
  };
  return blocks.map((block) => emitBlock(block, context, 'page')).filter(Boolean).join('\n\n');
}

export function noteToTypst(options: ConvertOptions): TypstNote {
  const shared = { images: [], equations: { count: 0 }, code: { count: 0 } } satisfies Shared;
  const sections = options.sections.map(({ name, text }) => {
    const body = emitSection(text, options, shared);
    return name === null ? body : `#heading(level: 1)[${escapeText(name)}];\n\n${body}`;
  });
  const title = escapeText(options.title);
  const marked = [
    typstTemplate(options.page, options.look),
    `#set document(title: [${title}])`,
    `#title[${title}]`,
    ...sections,
  ].join('\n');
  return { ...extractRegions(marked), images: shared.images, hasCode: shared.code.count > 0 };
}
