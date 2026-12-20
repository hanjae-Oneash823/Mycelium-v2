// Run: node --experimental-strip-types --no-warnings src/planner/projectTree.check.ts

function check(isOk: boolean, message: string): void {
  if (!isOk) throw new Error(`projectTree check failed: ${message}`);
}
const same = (actual: unknown, expected: unknown, message = ''): void =>
  check(JSON.stringify(actual) === JSON.stringify(expected), `${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
const assert = { equal: same, deepEqual: same };
import { DEFAULT_PROJECT_COLOR, ancestry, flattenTree, projectColor, projectPath, rootOf, subtreeIds } from './projectTree.ts';

const p = (id: string, parentId: string | null, colorHex: string | null = null) => ({ id, parentId, colorHex, name: id.toUpperCase() });
const tree = [p('a', null, '#111111'), p('b', 'a'), p('c', 'b', '#222222'), p('d', 'c'), p('e', null)];

assert.deepEqual(ancestry(tree, 'd').map((x) => x.id), ['d', 'c', 'b', 'a']);
assert.equal(rootOf(tree, 'd')?.id, 'a');
assert.equal(rootOf(tree, null), null);
assert.equal(projectColor(tree, 'b'), '#111111', 'inherits from the parent');
assert.equal(projectColor(tree, 'd'), '#222222', 'nearest ancestor wins');
assert.equal(projectColor(tree, 'e'), DEFAULT_PROJECT_COLOR);
assert.equal(projectPath(tree, 'c'), 'A / B / C');
assert.deepEqual([...subtreeIds(tree, 'b')].sort(), ['b', 'c', 'd']);
assert.deepEqual(flattenTree(tree).map(({ project, depth }) => `${project.id}${depth}`), ['a0', 'b1', 'c2', 'd3', 'e0']);

// A loop in bad data must not hang anything.
const loop = [p('x', 'y'), p('y', 'x')];
assert.equal(ancestry(loop, 'x').length, 2);
assert.equal(subtreeIds(loop, 'x').size, 2);
assert.deepEqual(flattenTree(loop), [], 'unreachable from the top level');

console.log('projectTree: ok');
