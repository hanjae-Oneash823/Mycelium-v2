// Run: node --experimental-strip-types src/editor/extensions/codeFence.check.ts
import { matchFenceLanguage } from './codeFence.ts';

function equal(line: string, expected: string | null): void {
  const match = matchFenceLanguage(line);
  // Rewriting the word must leave the rest of the line alone.
  const actual = match && `${line.slice(0, match.from)}[${match.name}]${line.slice(match.to)}`;
  if (actual !== expected) throw new Error(`codeFence: ${line} → ${actual}`);
}

equal('```', '```[]');
equal('```js', '```[js]');
equal('``` js title=x', '``` [js] title=x');
equal('~~~~py', '~~~~[py]');
equal('> - ```c++', '> - ```[c++]');
equal('plain', null);
console.log('codeFence: ok');
