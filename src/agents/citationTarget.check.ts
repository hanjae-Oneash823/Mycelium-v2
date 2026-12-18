// Runnable check: `node --experimental-strip-types src/agents/citationTarget.check.ts`
import { canvasTarget, noteSection, pdfPage } from './citationTarget.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`citationTarget check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

equal(['p.3', 'page=12', 'p3', 'Page 4', 'p.0', 'Methods', ''].map(pdfPage), [3, 12, 3, 4, null, null, null], 'page locators');

const note = [
  '# Plants',
  'intro',
  '## Light',
  'bends toward it',
  '```',
  '# not a heading',
  '```',
  '### Auxin',
  'the hormone',
  '## Water',
  'roots',
  '# Animals',
].join('\n');

const light = noteSection(note, 'Plants › Light');
equal(light?.text.split('\n')[0], '## Light', 'path match starts at its heading');
equal(light?.text.includes('### Auxin') && !light.text.includes('## Water'), true, 'a section keeps deeper headings, stops at a sibling');
equal(note.slice(light?.start ?? -1).startsWith('## Light'), true, 'start is the heading line offset');
equal(noteSection(note, 'auxin')?.text, '### Auxin\nthe hormone', 'last heading alone, case-insensitive');
equal(noteSection(note, 'Wrong › Water')?.text, '## Water\nroots', 'a broken path falls back to its last heading');
equal(noteSection(note, 'not a heading'), null, 'headings in code fences are ignored');
equal(noteSection(note, ''), null, 'empty locator');

equal(canvasTarget('card:abc-1'), { kind: 'card', id: 'abc-1' }, 'card locator');
equal(canvasTarget('group:g2'), { kind: 'group', id: 'g2' }, 'group locator');
equal(['', 'p.3', 'card:'].map(canvasTarget), [null, null, null], 'not canvas locators');

console.log('citationTarget check passed');
