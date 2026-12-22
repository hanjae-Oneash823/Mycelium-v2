// Runnable check for the Projects tab's Gantt bars:
//   node --experimental-strip-types --no-warnings src/planner/finishedSpan.check.ts
import type { PlannerNode } from '../db/queries/planner/types.ts';
import { daysBetween, finishedSpan, weeksLong } from './finishedSpan.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`finishedSpan check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

// Local noon, so the calendar day is the same in every time zone.
const finished = (day: string, partial: Partial<PlannerNode> = {}): PlannerNode =>
  ({ projectId: 'a', isRoutine: false, isCompleted: true, actualCompletedAt: new Date(`${day}T12:00:00`).toISOString(), ...partial }) as PlannerNode;
const ids = new Set(['a', 'a-child']);

// 2026-03-02 is a Monday.
const span = finishedSpan([
  finished('2026-03-18', { projectId: 'a-child' }),
  finished('2026-03-04'),
  finished('2026-03-08'),
  finished('2026-01-01', { projectId: 'other' }),
  finished('2026-01-01', { isRoutine: true }),
  finished('2026-01-01', { isCompleted: false }),
  finished('2026-01-01', { projectId: null }),
], ids);
equal(span, {
  first: '2026-03-04', last: '2026-03-18',
  weeks: [{ weekStart: '2026-03-02', count: 2 }, { weekStart: '2026-03-16', count: 1 }],
  total: 3, peak: 2,
}, 'runs first to last finish, subprojects included; other projects, routines and open tasks are ignored');

equal(finishedSpan([finished('2026-03-04', { isCompleted: false, actualCompletedAt: null })], ids), null, 'nothing finished means no bar');
const oneDay = finishedSpan([finished('2026-03-04')], ids);
equal([oneDay?.first, oneDay?.last], ['2026-03-04', '2026-03-04'], 'one finished task is a one-day bar');

equal(daysBetween('2026-03-01', '2026-04-01'), 31, 'counts whole days across a clock change');
equal([weeksLong({ first: '2026-03-04', last: '2026-03-04' }), weeksLong({ first: '2026-03-02', last: '2026-03-22' })], [1, 3], 'length in weeks is at least one');
console.log('finishedSpan check passed');
