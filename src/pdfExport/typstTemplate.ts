// The look of an exported PDF: small margins, Computer Modern, thin rules, black on white.
import type { PageLayout } from './pageLayout.ts';

export const FONT_STYLES = ['serif', 'sans'] as const;
export type FontStyle = (typeof FONT_STYLES)[number];
export const CODE_BACKGROUNDS = ['white', 'grey', 'dark'] as const;
export type CodeBackground = (typeof CODE_BACKGROUNDS)[number];

export interface ExportLook {
  font: FontStyle;
  codeBackground: CodeBackground;
}

/** Korean comes from the system: a serif for text, and for bold a gothic, since the Mac's serif has no bold.
 *  Typst carries no sans, so that comes from the system too. Equations stay in Computer Modern. */
const FONTS: Record<FontStyle, { text: string; bold: string; korean: string }> = {
  serif: {
    text: '("New Computer Modern", "Noto Serif KR", "AppleMyungjo", "Apple SD Gothic Neo")',
    bold: '("New Computer Modern", "Apple SD Gothic Neo")',
    korean: '"Noto Serif KR", "AppleMyungjo"',
  },
  sans: {
    text: '("Helvetica Neue", "Arial", "Apple SD Gothic Neo", "Noto Sans KR")',
    bold: '("Helvetica Neue", "Arial", "Apple SD Gothic Neo", "Noto Sans KR")',
    korean: '"Apple SD Gothic Neo", "Noto Sans KR"',
  },
};
const CODE_FONTS = '("DejaVu Sans Mono", "Apple SD Gothic Neo")';

const LIGHT_CODE = '(keyword: "#0b5cad", string: "#1a7135", number: "#a83a1a", function: "#805300", type: "#7a3e9d", property: "#0f6670", comment: "#626975")';
const DARK_CODE = '(keyword: "#7cb7ff", string: "#8fd08a", number: "#f0937a", function: "#e6c07b", type: "#c9a0f0", property: "#6fd0d6", comment: "#929aa5")';
const CODE_BLOCKS: Record<CodeBackground, { fill: string; stroke: string; text: string; colors: string }> = {
  white: { fill: 'white', stroke: '0.4pt + luma(170)', text: 'black', colors: LIGHT_CODE },
  grey: { fill: 'luma(244)', stroke: 'none', text: 'black', colors: LIGHT_CODE },
  dark: { fill: 'rgb("#1e1f22")', stroke: 'none', text: 'rgb("#e4e5e7")', colors: DARK_CODE },
};

/** Page breaks: a heading sticks to what follows it, and `fig`, `code`, `quoted` and short tables never split. */
export function typstTemplate(page: PageLayout, look: ExportLook): string {
  const fonts = FONTS[look.font];
  const codeBlock = CODE_BLOCKS[look.codeBackground];
  const height = page.heightMm === null ? 'auto' : `${page.heightMm}mm`;
  return `
#let text-width = ${page.textWidthMm}mm
#let is-endless = ${page.heightMm === null}
#set page(
  width: ${page.widthMm}mm, height: ${height}, margin: (x: ${page.marginXMm}mm, y: ${page.marginYMm}mm), columns: ${page.columns},
  footer: context if counter(page).final().first() > 1 { align(center, text(0.85em, counter(page).display("1"))) },
)
#set columns(gutter: ${page.gutterMm}mm)
#set text(font: ${fonts.text}, size: ${page.fontSizePt}pt, lang: "en")
#set par(justify: true, leading: 0.58em, spacing: 0.85em)
#set list(indent: 0.4em, body-indent: 0.5em, spacing: 0.6em)
#set enum(indent: 0.4em, body-indent: 0.5em, spacing: 0.6em)
#show list: set block(above: 0.7em, below: 0.85em)
#show enum: set block(above: 0.7em, below: 0.85em)
#show strong: set text(font: ${fonts.bold})
#show heading: set text(font: ${fonts.bold}, size: ${page.fontSizePt}pt, hyphenate: false)
#show heading: set par(justify: false)
#show heading: set block(above: 1.35em, below: 0.7em)
#show heading.where(level: 1): set text(size: ${page.fontSizePt * 1.3}pt)
#show heading.where(level: 2): set text(size: ${page.fontSizePt * 1.13}pt)
#show heading.where(level: 4): set text(style: "italic", weight: "regular")
#show heading.where(level: 5): set text(style: "italic", weight: "regular")
#show heading.where(level: 6): set text(style: "italic", weight: "regular")
#show math.equation: set text(font: ("New Computer Modern Math", ${fonts.korean}))
#show math.equation.where(block: true): set block(above: 0.9em, below: 0.9em, breakable: false)
#show link: set text(fill: rgb("#1a4a8a"))
#set raw(theme: none)
#show raw: set text(font: ${CODE_FONTS}, size: 1em)

#let title(body) = {
  let content = align(center, text(1.6em, font: ${fonts.bold}, weight: "bold", hyphenate: false, par(justify: false, body)))
  ${page.columns === 2
    ? 'place(top + center, scope: "parent", float: true, clearance: 1.6em, block(width: 100%, content))'
    : 'block(width: 100%, below: 1.5em, content)'}
}

// \`img\` draws the image at a width. \`fit\` holds how much typst_pdf.rs shrank each image that nearly fit the
// rest of its page; it finds them by the marks at the start and end of the figure (\`movable\` ones only).
#let fit = json("fit.json")
#let mark(name) = block(height: 0pt, above: 0pt, below: 0pt, [#metadata(none)#label(name)])
#let fig(id, img, width, caption: none, movable: true, wide: false) = {
  let legend = if caption != none { text(0.88em, par(justify: false, caption)) }
  let body = layout(size => {
    let gap = 0.5em.to-absolute()
    let wanted = calc.min((width * text-width).to-absolute(), size.width) * fit.at(id, default: 1)
    let legend-height = if legend == none { 0pt } else { measure(block(width: size.width, legend)).height + gap }
    let height = measure(img(wanted)).height
    let room = if is-endless { height } else { size.height - legend-height }
    align(center, {
      if movable { mark(id + "-top") }
      block(above: 0pt, below: 0pt, img(if height > room { wanted * (room / height) } else { wanted }))
      if movable { mark(id + "-bottom") }
      if legend != none { block(above: gap, below: 0pt, legend) }
    })
  })
  if wide {
    place(auto, scope: "parent", float: true, clearance: 1.4em, body)
  } else {
    if movable { block(height: 0pt, above: 1.1em, below: 0pt, [#metadata(none)#label(id + "-start")]) }
    block(width: 100%, breakable: false, above: if movable { 0pt } else { 1.1em }, below: 1.1em, {
      body
      if movable { mark(id + "-end") }
    })
  }
}

#let tbl(columns: 1, align: left, header: (), whole: false, wide: false, ..cells) = {
  // An extra column, invisible, whose cells tie the first three rows together and the last three.
  let count = calc.quo(cells.pos().len(), columns)
  let tie(row) = if whole or count < 6 { ([],) } else if row == 0 or row == count - 3 {
    (table.cell(rowspan: 3, breakable: false, inset: 0pt, []),)
  } else if row < 3 or row > count - 3 { () } else { ([],) }
  set text(0.92em)
  set par(justify: false)
  let body = block(width: 100%, breakable: not whole, above: 1.1em, below: 1.1em, std.align(center, table(
    columns: (auto,) * columns + (0pt,), align: align + (left,), stroke: none,
    inset: (x, _) => if x == columns { 0pt } else { (x: 0.55em, y: 0.38em) },
    table.header(table.hline(stroke: 0.8pt), ..header.map(strong), [], table.hline(stroke: 0.4pt)),
    ..cells.pos().chunks(columns).enumerate().map(((row, line)) => line.map(cell => table.cell(breakable: false, cell)) + tie(row)).flatten(),
    table.hline(stroke: 0.8pt),
  )))
  if wide { place(auto, scope: "parent", float: true, clearance: 1.4em, body) } else { body }
}

// \`lines\` holds each line's (kind, text) pieces, or none for code in an unknown language. Keywords are bold and
// comments italic too, so the structure survives a black-and-white print.
#let code-colors = ${codeBlock.colors}
#let code-piece((kind, body)) = if kind not in code-colors { text(body) } else {
  text(
    fill: rgb(code-colors.at(kind)),
    weight: if kind == "keyword" { "bold" } else { "regular" },
    style: if kind == "comment" { "italic" } else { "normal" },
    body,
  )
}
#let code(body, lines: none, whole: true) = block(
  width: 100%, breakable: not whole, above: 1em, below: 1em, inset: (x: 0.7em, y: 0.6em), radius: 2pt,
  fill: ${codeBlock.fill}, stroke: ${codeBlock.stroke},
  {
    set text(0.8em, fill: ${codeBlock.text})
    set par(justify: false, leading: 0.55em)
    show raw.line: it => if lines == none { it } else { lines.at(it.number - 1, default: ()).map(code-piece).join() }
    raw(body, block: true)
  },
)

#let quoted(body, heading: none, whole: true) = block(
  width: 100%, breakable: not whole, above: 1em, below: 1em, inset: (left: 0.9em, y: 0.25em),
  stroke: (left: if heading == none { 0.6pt + luma(150) } else { 1.4pt + black }),
  { if heading != none { block(below: 0.55em, sticky: true, strong(heading)) }; body },
)

#let tick(done) = box(width: 0.72em, height: 0.72em, baseline: 0.06em, stroke: 0.5pt, radius: 1pt, if done {
  place(line(start: (18%, 52%), end: (42%, 78%), stroke: 0.8pt))
  place(line(start: (42%, 78%), end: (84%, 20%), stroke: 0.8pt))
})
#let tasks(..items) = block(above: 0.7em, below: 0.85em, inset: (left: 0.4em), grid(
  columns: (auto, 1fr), column-gutter: 0.55em, row-gutter: 0.6em,
  ..items.pos().map(((done, body)) => (tick(done), body)).flatten(),
))
#let missing(body) = text(fill: luma(110), style: "italic", body)
`;
}
