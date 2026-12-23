// Run: node --experimental-strip-types src/editor/extensions/headingNumbers.check.ts
import { markdown } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { headingNumbers, numberHeadings } from './headingNumbers.ts';

function equal(actual: readonly string[], expected: readonly string[], message: string): void {
  if (actual.join(' ') !== expected.join(' ')) throw new Error(`headingNumbers: ${message}: got ${actual.join(' ')}`);
}

equal(numberHeadings([1, 2, 2, 3, 1, 2]), ['1', '1.1', '1.2', '1.2.1', '2', '2.1'], 'nesting restarts under each parent');
equal(numberHeadings([2, 3, 2]), ['1', '1.1', '2'], 'a note without H1 starts at 1');
equal(numberHeadings([1, 3, 2, 3]), ['1', '1.1', '1.2', '1.2.1'], 'skipped levels add no zeros or repeats');
equal(numberHeadings([3, 1]), ['1', '2'], 'a shallower heading later continues the count');

const doc = '# A\n\n```\n# not a heading\n```\n\n## B\n';
const state = EditorState.create({ doc, extensions: [markdown()] });
const tree = ensureSyntaxTree(state, doc.length);
if (!tree) throw new Error('headingNumbers: no tree');
equal([...headingNumbers(tree)].flat().map(String), ['0', '1', String(doc.indexOf('## B')), '1.1'], 'positions, skipping code');
console.log('headingNumbers: ok');
