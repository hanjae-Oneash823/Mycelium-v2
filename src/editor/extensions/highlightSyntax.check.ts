// Run: node --experimental-strip-types src/editor/extensions/highlightSyntax.check.ts
import { parser } from '@lezer/markdown';
import { HighlightSyntax } from './highlightSyntax.ts';

const highlightParser = parser.configure(HighlightSyntax);

function highlights(text: string): string[] {
  const found: string[] = [];
  highlightParser.parse(text).iterate({
    enter: (node) => {
      if (node.name === 'Highlight') found.push(text.slice(node.from, node.to));
    },
  });
  return found;
}

function equal(text: string, expected: string[]): void {
  const actual = highlights(text);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`highlightSyntax: ${text} → ${JSON.stringify(actual)}`);
}

equal('a ==b c== d', ['==b c==']);
equal('==whole==', ['==whole==']);
equal('- ==**bold**== item', ['==**bold**==']);
for (const plain of ['a == b == c', '==open', '===x===', '`==code==`']) equal(plain, []);
console.log('highlightSyntax ok');
