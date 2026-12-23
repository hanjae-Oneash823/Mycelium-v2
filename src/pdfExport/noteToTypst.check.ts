// Run: node --experimental-strip-types src/pdfExport/noteToTypst.check.ts
import { noteToTypst, type ConvertOptions } from './noteToTypst.ts';
import { separateBlocks } from './noteSource.ts';
import { pageLayout } from './pageLayout.ts';
import { regionAt } from './typstText.ts';

const START = '#title[T]\n';

function convert(text: string, options: Partial<ConvertOptions> = {}) {
  return noteToTypst({
    title: 'T', sections: [{ name: null, text }], page: pageLayout('a4', 1), look: { font: 'serif', codeBackground: 'white' }, hasHeadingNumbers: false,
    widthOf: () => ({ percent: 60, isFixed: false }), failed: new Set(), ...options,
  });
}

function body(text: string, options: Partial<ConvertOptions> = {}): string {
  const { source } = convert(text, options);
  return source.slice(source.indexOf(START) + START.length);
}

function equal(actual: unknown, expected: unknown, message: string): void {
  if (actual !== expected) throw new Error(`noteToTypst: ${message}\n  got      ${String(actual)}\n  expected ${String(expected)}`);
}

function includes(text: string, part: string, message: string): void {
  if (!text.includes(part)) throw new Error(`noteToTypst: ${message}\n  ${part}\n  not in ${text}`);
}

// Nothing typed in a note may run as Typst code.
equal(body('#read("/etc/hosts") $ @x <y> [z] a_b_c'), '\\#read("\\/etc\\/hosts") \\$ \\@x \\<y\\> \\[z\\] a\\_b\\_c', 'text is escaped');
equal(body('**a**(b)'), '#strong[a];(b)', 'text after formatting is not read as arguments');
equal(body('`"); #x("`'), '#text(0.88em, raw("\\"); #x(\\""));', 'code cannot leave its string');
equal(body('1986\\. A year'), '1986\\. A year', 'a number at the start of a line is no list');

// The editor ends blocks line by line.
equal(separateBlocks('- a\ntext\n> q\nmore\n> [!tip] x\n> y\n> [!note] z'), '- a\n\ntext\n> q\n\nmore\n> [!tip] x\n> y\n\n> [!note] z', 'blocks end where the editor ends them');
equal(separateBlocks('```\n- a\nb\n```'), '```\n- a\nb\n```', 'code is left alone');
equal(separateBlocks('---\ntags: x\n---\ntext'), 'text', 'frontmatter is dropped');
equal(body('one\ntwo'), 'one\n\ntwo', 'each line is its own paragraph');

// Math is found before markdown can touch it.
includes(body('$a_1*b_2*c$'), 'eval("a_1 * b_2 * c", mode: "math")', 'underscores and stars belong to the equation');
equal(body('costs $5 and $10'), 'costs \\$5 and \\$10', 'prices are not math');
includes(body('`$x$`'), 'raw("$x$")', 'math in code stays code');
equal(body('$x$', { failed: new Set(['math-0']) }), '#raw("x");', 'a failed equation shows its source');

includes(body('- [x] a\n- [ ] b'), '#tasks((true, [a]), (false, [b]));', 'tasks');
includes(body('3. a\n4. b'), '#enum(start: 3, [a], [b]);', 'numbered lists keep their start');
includes(body('| a | b |\n|--|--:|\n|  | x |'), 'align: (left, right,)', 'table alignment');
includes(body('| a | b |\n|--|--:|\n|  | x |'), '[], [x]', 'empty table cells keep their place');
includes(body('> [!tip] Go **on**\n> now'), 'heading: [Go #strong[on];], [now]', 'callouts');
includes(body('# A\n## B', { hasHeadingNumbers: true }), '[1.1#h(0.6em);B]', 'heading numbers');
equal(body('[[lab/Blot.md#Day 2]] [[a|b]]'), 'Blot › Day 2 b', 'wikilinks show their label');

includes(body('```js\nconst a = "x"\n\n// é\n```'), '(("keyword", "const"), ("", " a = "), ("string", "\\"x\\""),), (), (("comment", "// é"),),)', 'code is colored line by line');
includes(body('```\r\na\tb\r\n```'), '#code("a  b", lines: none', 'code in no language stays plain');
equal(convert('`x`').hasCode, false, 'inline code is no code block');
equal(convert('- a\n  ```\n  x\n  ```').hasCode, true, 'a code block in a list counts');

const twice = convert('한글 ![Cap|300](a b.png)\n![](a b.png)');
equal(twice.images.map((image) => `${image.key} ${image.caption} ${image.widthPx}`).join(), 'a b.png#0 Cap 300,a b.png#1  null', 'images');
equal(regionAt(twice.regions, [twice.source.lastIndexOf('image("image-1"')]), 'image-1', 'an image is found by its place in the source');
includes(body('![](a.png)', { page: pageLayout('a4', 2) }), 'wide: true', 'over half the page spans both columns');
includes(body('# H\n![](a.png)'), 'movable: false', 'an image right after a heading stays attached to it');
equal(pageLayout('long', 2).columns, 1, 'one long page has one column');

console.log('noteToTypst: ok');
