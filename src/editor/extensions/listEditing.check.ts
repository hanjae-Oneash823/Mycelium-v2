// Run: node --experimental-strip-types src/editor/extensions/listEditing.check.ts
import { matchTaskMarker } from './listEditing.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`listEditing check failed: ${message}`);
}

equal(matchTaskMarker('- [ ]'), { from: 2, to: 5, isChecked: false }, '- [ ]');
equal(matchTaskMarker('    - [x] done'), { from: 6, to: 10, isChecked: true }, '    - [x] done');
equal(matchTaskMarker('1. [X] done'), { from: 3, to: 7, isChecked: true }, '1. [X] done');
for (const text of ['- [x](url)', '- []', '[ ] no marker', '- [ ]text', '- plain']) {
  equal(matchTaskMarker(text), null, text);
}
console.log('listEditing ok');
