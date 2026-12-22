import type { PlannerNode } from '../db/queries/planner/types.ts';
import { localDay } from './projectFlow.ts';

// Pure logic behind the Projects tab's Gantt view (see finishedSpan.check.ts). Bars come only from when things were finished; nobody sets dates.

const MS_PER_DAY = 86_400_000;
const DAYS_IN_WEEK = 7;

/** From a project's first finished task, event or routine to its last, with how many were finished on each day that had any. */
export interface FinishedSpan {
  /** Local calendar days, YYYY-MM-DD. */
  first: string;
  last: string;
  /** Oldest first. */
  days: { day: string; count: number }[];
  total: number;
}

/** The span over a set of projects (a project and its subprojects), or null when nothing in them is finished. Tasks, events and routine occurrences all count, unlike in the planner's other tallies. */
export function finishedSpan(nodes: readonly PlannerNode[], projectIds: ReadonlySet<string>): FinishedSpan | null {
  const days = nodes
    .filter((node) => node.isCompleted && node.projectId !== null && projectIds.has(node.projectId))
    .flatMap((node) => (node.actualCompletedAt ? [localDay(node.actualCompletedAt)] : []))
    .sort();
  if (days.length === 0) return null;
  const counts = new Map<string, number>();
  for (const day of days) counts.set(day, (counts.get(day) ?? 0) + 1);
  return {
    first: days[0],
    last: days[days.length - 1],
    days: [...counts].map(([day, count]) => ({ day, count })),
    total: days.length,
  };
}

/** Whole days from one calendar day to another; counted in UTC so a clock change can't lose one. */
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);

/** How many weeks a span covers, rounded, at least one. */
export const weeksLong = (span: Pick<FinishedSpan, 'first' | 'last'>): number => Math.max(1, Math.round((daysBetween(span.first, span.last) + 1) / DAYS_IN_WEEK));

/** The span's counts in steps of `size` days, empty steps included. Steps are counted from `origin`, so every project's line up; `from` is a step's first day, in days after it. */
export function finishedPer(span: Pick<FinishedSpan, 'days' | 'first' | 'last'>, origin: string, size: number): { from: number; count: number }[] {
  const stepOf = (day: string) => Math.floor(daysBetween(origin, day) / size);
  const firstStep = stepOf(span.first);
  const steps = Array.from({ length: stepOf(span.last) - firstStep + 1 }, () => 0);
  for (const { day, count } of span.days) steps[stepOf(day) - firstStep] += count;
  return steps.map((count, index) => ({ from: (firstStep + index) * size, count }));
}
