// Run: node --experimental-strip-types --no-warnings src/planner/projectDrop.check.ts
import { dropZoneAt, planDrop, withAncestors } from './projectDrop.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`projectDrop check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const p = (id: string, parentId: string | null, status = 'active') => ({ id, parentId, status });
// a > (b > c, d), e
const tree = [p('a', null), p('b', 'a'), p('c', 'b'), p('d', 'a'), p('e', null)];

equal(dropZoneAt(2, 40, false), 'before', 'top edge');
equal(dropZoneAt(20, 40, false), 'inside', 'middle');
equal(dropZoneAt(38, 40, false), 'after', 'bottom edge');
equal(dropZoneAt(38, 40, true), 'inside', 'under a row that shows children is inside it, not after it');

equal(planDrop(tree, 'e', { targetId: 'b', zone: 'inside' }), { parentId: 'b', orderedIds: ['c', 'e'] }, 'nesting appends');
equal(planDrop(tree, 'e', { targetId: 'd', zone: 'before' }), { parentId: 'a', orderedIds: ['b', 'e', 'd'] }, 'between two subprojects');
equal(planDrop(tree, 'c', { targetId: 'a', zone: 'after' }), { parentId: null, orderedIds: ['a', 'c', 'e'] }, 'out to the top level');
equal(planDrop(tree, 'd', { targetId: 'b', zone: 'before' }), { parentId: 'a', orderedIds: ['d', 'b'] }, 'reorder among siblings');
equal(planDrop(tree, 'a', { targetId: 'c', zone: 'inside' }), null, 'never into its own subtree');
equal(planDrop(tree, 'a', { targetId: 'a', zone: 'after' }), null, 'never onto itself');
equal(planDrop(tree, 'b', { targetId: 'd', zone: 'before' }), null, 'already there');
equal(planDrop(tree, 'c', { targetId: 'b', zone: 'inside' }), null, 'already inside');

const mixed = [p('a', null, 'done'), p('b', 'a'), p('c', 'a', 'done'), p('d', null)];
equal(withAncestors(mixed, (x) => x.status === 'active').map((x) => x.id), ['a', 'b', 'd'], 'an active project under a finished one keeps its parent in view');
equal(withAncestors(mixed, (x) => x.status !== 'active').map((x) => x.id), ['a', 'c'], 'and the other way round');

console.log('projectDrop: ok');
