// Runnable check for the planner data layer. It runs the real migration and the
// real query modules against an in-memory SQLite (node:sqlite):
//   node --experimental-strip-types --no-warnings src/db/queries/planner/planner.check.ts
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import type Database from '@tauri-apps/plugin-sql';
import { cascadeProjectStatus, createProject, deleteProject, listProjects, moveProject, setPinOrder, setProjectPinned, updateProject } from './structure.ts';
import { createGroup, deleteGroup, listGroups, setNodeGroups } from './groups.ts';
import { addEdge, addSubTask, createNode, deleteNode, getNode, listEdges, listNodes, listSubTasks, setNodeCompleted, setNodeOrder, setSubTaskCompleted, updateNode } from './nodes.ts';
import { generateOccurrenceDates, ruleOccurrenceDates } from './occurrences.ts';
import {
  cancelException, createRoutine, setRoutineArchived, deleteRoutine, moveRoutineOccurrence, skipRoutineRange, fillMissingRoutineNodes, generateRoutineNodes, getRoutine, regenerateRoutineNodes,
  routineCompletedCounts, updateRoutine, type RoutineFields,
} from './routines.ts';
import {
  addNodesToSession, rootBreakdown, createLocation, createSession, deleteSession, endSession, finishNode, generateSessionTitle,
  getActiveSession, listSessionNodes, markNodeIncomplete, startNode, startSession,
} from './sessions.ts';
import type { RoutineRuleInput } from './types.ts';
import { withNodeAdded, withNodeCompleted, withNodeEdited, withNodeOrder, withNodeRemoved, type PlannerData } from '../../../planner/optimisticPatches.ts';
import { localDateKey } from './util.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`planner check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

async function throws(run: () => Promise<unknown>, message: string): Promise<void> {
  try {
    await run();
  } catch {
    return;
  }
  throw new Error(`planner check failed: ${message} (expected an error)`);
}

function openDb(): Database {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0001_init.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0002_pools.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0003_freezer.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0004_grill.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0005_grill_order.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0006_sprints.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0007_routine_archive.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0008_icons.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0009_arc_order.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0010_now_later_someday.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0011_projects_unify.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0012_pin_order.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../migrations/planner/0013_drop_arcs_sprints.sql', import.meta.url), 'utf8'));
  sqlite.exec("INSERT INTO planner_groups (id, name, color_hex, sort_order, is_ungrouped, created_at) VALUES ('g-ungrouped', 'ungrouped', '#888', 0, 1, '2026-01-01T00:00:00.000Z')");
  return {
    select: async (sql: string, params: unknown[] = []) => sqlite.prepare(sql).all(...(params as never[])).map((row) => ({ ...row })),
    execute: async (sql: string, params: unknown[] = []) => {
      const result = sqlite.prepare(sql).run(...(params as never[]));
      return { rowsAffected: Number(result.changes), lastInsertId: Number(result.lastInsertRowid) };
    },
  } as unknown as Database;
}

const rule = (partial: Partial<RoutineRuleInput>): RoutineRuleInput => ({
  freq: 'weekly', repeatInterval: 1, days: [], startDate: '2026-03-02', endMode: 'count', endCount: 52, endDate: null,
  startTime: null, durationMinutes: null, exceptions: [], ...partial,
});

const shiftDays = (days: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return localDateKey(date);
};

// ── occurrences (pure) ────────────────────────────────────────────────────────

// 2026-03-02 is a Monday. Mon/Wed/Fri for two weeks, then only the first 4 by count.
equal(
  ruleOccurrenceDates(rule({ days: [1, 3, 5], endMode: 'date', endDate: '2026-03-13' })),
  ['2026-03-02', '2026-03-04', '2026-03-06', '2026-03-09', '2026-03-11', '2026-03-13'],
  'weekly Mon/Wed/Fri until a date',
);
equal(ruleOccurrenceDates(rule({ days: [1, 3, 5], endCount: 4 })), ['2026-03-02', '2026-03-04', '2026-03-06', '2026-03-09'], 'count limits occurrences');
// Exceptions are removed AFTER the count is applied, so skipping one date shortens the list.
equal(ruleOccurrenceDates(rule({ days: [1, 3, 5], endCount: 4, exceptions: ['2026-03-04'] })), ['2026-03-02', '2026-03-06', '2026-03-09'], 'exceptions apply after count');
equal(ruleOccurrenceDates(rule({ freq: 'manual', startDate: '2026-05-05' })), ['2026-05-05'], 'manual rule is one date');
equal(ruleOccurrenceDates(rule({ freq: 'daily', repeatInterval: 3, endCount: 3, startDate: '2026-03-01' })), ['2026-03-01', '2026-03-04', '2026-03-07'], 'every 3 days');
equal(ruleOccurrenceDates(rule({ freq: 'weekly', repeatInterval: 2, endCount: 2, startDate: '2026-03-02' })), ['2026-03-02', '2026-03-16'], 'every 2 weeks, no weekdays');
// Mycelium quirk kept on purpose: a day-31 monthly rule overflows via Date.setMonth.
equal(ruleOccurrenceDates(rule({ freq: 'monthly', startDate: '2026-01-31', endCount: 3 })), ['2026-01-31', '2026-03-03', '2026-04-03'], 'monthly day-31 overflow quirk');
// With no end date a rule looks one year ahead, inclusive of the anniversary day.
equal(generateOccurrenceDates({ freq: 'daily', interval: 1 }, '2026-01-01').length, 366, 'no end date looks one year ahead');

// ── structure ─────────────────────────────────────────────────────────────────

{
  const db = openDb();
  const thesis = await createProject(db, { name: 'Thesis', colorHex: '#8b82be' });
  const review = await createProject(db, { name: 'Lit review', parentId: thesis.id });
  const deep = await createProject(db, { name: 'Search terms', parentId: review.id });
  const node = await createNode(db, { title: 'Read paper', projectId: review.id });
  equal([review.colorHex, review.sortOrder], [null, 1], 'a subproject inherits its color and ranks among its siblings');

  await throws(() => moveProject(db, thesis.id, deep.id), 'a project cannot move under its own subproject');
  await throws(() => moveProject(db, thesis.id, thesis.id), 'or under itself');

  await cascadeProjectStatus(db, thesis.id, 'done');
  equal((await listProjects(db)).map((project) => project.status), ['done', 'done', 'done'], 'status cascades to every depth');

  await updateProject(db, review.id, { colorHex: '#123456' });
  await deleteProject(db, review.id);
  equal((await listProjects(db)).find((project) => project.id === deep.id)?.colorHex, '#123456', 'a moved-up subproject keeps the color it inherited');
  equal((await listProjects(db)).find((project) => project.id === deep.id)?.parentId, thesis.id, 'deleting a project moves its subprojects up');
  equal((await getNode(db, node.id))?.projectId, thesis.id, 'and its tasks up');

  const loose = await createProject(db, { name: 'Loose', isPinned: true });
  await setProjectPinned(db, deep.id, true);
  const pinOrder = async () => (await listProjects(db)).filter((project) => project.isPinned).map((project) => [project.name, project.pinOrder]);
  equal(await pinOrder(), [['Search terms', 2], ['Loose', 1]], 'each new pin goes last');
  await setPinOrder(db, [deep.id, loose.id]);
  await setProjectPinned(db, loose.id, false);
  equal(await pinOrder(), [['Search terms', 1]], 'unpinning drops the place');
}

// 0011 + 0012: arcs, projects and sprints merge into one tree without losing a task.
{
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  const run = (name: string) => sqlite.exec(readFileSync(new URL(`../../migrations/planner/${name}.sql`, import.meta.url), 'utf8'));
  ['0001_init', '0002_pools', '0003_freezer', '0004_grill', '0005_grill_order', '0006_sprints', '0007_routine_archive', '0008_icons', '0009_arc_order', '0010_now_later_someday'].forEach(run);
  sqlite.exec(`
    INSERT INTO arcs (id, name, color_hex, icon, sort_order, created_at) VALUES ('arc', 'School', '#ff0000', 'Brain', 1, '2026-01-01');
    INSERT INTO projects (id, arc_id, name, created_at) VALUES ('proj', 'arc', 'Thesis', '2026-01-02');
    INSERT INTO sprints (id, name, arc_id, project_id, status, sort_order, created_at) VALUES
      ('s-active', 'Figures', 'arc', 'proj', 'active', 2, '2026-01-03'),
      ('s-done', 'Midterm', 'arc', NULL, 'done', 1, '2026-01-04'),
      ('s-loose', 'Side', NULL, NULL, 'active', 3, '2026-01-05');
    INSERT INTO nodes (id, title, arc_id, project_id, sprint_id, created_at, updated_at) VALUES
      ('n-arc', 'a', 'arc', NULL, NULL, '', ''), ('n-proj', 'p', 'arc', 'proj', NULL, '', ''),
      ('n-sprint', 's', 'arc', 'proj', 's-active', '', ''), ('n-none', 'x', NULL, NULL, NULL, '', '');
    INSERT INTO routines (id, title, arc_id, project_id, created_at, updated_at) VALUES ('r', 'Gym', 'arc', NULL, '', '');
  `);
  run('0011_projects_unify');
  run('0012_pin_order');
  run('0013_drop_arcs_sprints');
  const rows = (sql: string) => sqlite.prepare(sql).all().map((row) => ({ ...row }));
  equal(rows("SELECT name FROM sqlite_master WHERE name IN ('arcs', 'sprints') OR sql LIKE '%arc_id%' OR sql LIKE '%sprint_id%'"), [], '0013 leaves no arc or sprint schema behind');
  equal(rows('PRAGMA foreign_key_check'), [], 'and every reference still resolves');
  equal(rows('PRAGMA foreign_keys'), [{ foreign_keys: 1 }], 'with foreign keys back on');
  equal(rows('SELECT id, parent_id AS parent, color_hex AS color, icon, status, is_pinned AS pinned, pin_order AS pinOrder FROM projects ORDER BY id'), [
    { id: 'arc', parent: null, color: '#ff0000', icon: 'Brain', status: 'active', pinned: 0, pinOrder: null },
    { id: 'proj', parent: 'arc', color: null, icon: '', status: 'active', pinned: 0, pinOrder: null },
    { id: 's-active', parent: 'proj', color: null, icon: '', status: 'active', pinned: 1, pinOrder: 2 },
    { id: 's-done', parent: 'arc', color: null, icon: '', status: 'done', pinned: 0, pinOrder: null },
    { id: 's-loose', parent: null, color: null, icon: '', status: 'active', pinned: 1, pinOrder: 3 },
  ], 'arcs become top-level projects, sprints become subprojects (active ones pinned, keeping their rank)');
  equal(rows('SELECT id, project_id AS project FROM nodes ORDER BY id'), [
    { id: 'n-arc', project: 'arc' }, { id: 'n-none', project: null }, { id: 'n-proj', project: 'proj' }, { id: 'n-sprint', project: 's-active' },
  ], 'each task moves to its innermost container');
  equal(rows('SELECT project_id AS project FROM routines'), [{ project: 'arc' }], 'a routine with only an arc moves to it');
}

// ── skipping and moving single occurrences ────────────────────────────────────

{
  const db = openDb();
  const start = shiftDays(2);
  const fields: RoutineFields = {
    title: 'Gym', nodeType: 'event', projectId: null, importanceLevel: 0, groupIds: [],
    rules: [rule({ freq: 'daily', startDate: start, endCount: 6, startTime: '07:00', durationMinutes: 60 })],
  };
  const routine = await createRoutine(db, fields);
  const day = (n: number) => shiftDays(2 + n);
  const dates = async () => (await listNodes(db, { routineId: routine.id })).map((node) => node.plannedStartAt);

  await skipRoutineRange(db, routine.id, day(1), day(2));
  equal((await dates()).length, 4, 'skipping a range deletes those nodes');
  equal((await getRoutine(db, routine.id))?.rules[0].exceptions, [day(1), day(2)], 'and records them as exceptions');
  await fillMissingRoutineNodes(db);
  equal((await dates()).length, 4, 'a startup top-up does not bring skipped days back');
  await cancelException(db, routine.id, day(1));
  equal((await dates()).length, 5, 'restoring a skipped day brings its node back');

  await moveRoutineOccurrence(db, routine.id, day(0), day(0), '18:30');
  const [first] = await listNodes(db, { routineId: routine.id });
  equal([first.plannedStartAt, first.estimatedDurationMinutes], [`${day(0)}T18:30:00`, 60], 'moving within a day changes the time and keeps the duration');
  await fillMissingRoutineNodes(db);
  equal((await dates()).length, 5, 'a moved occurrence is not duplicated by a top-up');

  await throws(() => moveRoutineOccurrence(db, routine.id, day(0), day(3), '07:00'), 'moving onto a day that already has an occurrence is refused');
  await moveRoutineOccurrence(db, routine.id, day(0), day(2), '09:00');
  equal((await dates()).includes(`${day(2)}T09:00:00`), true, 'moving to a skipped day works');
  equal((await dates()).some((at) => at?.startsWith(day(0))), false, 'and leaves nothing behind on the old day');
  await moveRoutineOccurrence(db, routine.id, day(2), day(0), '07:00');
  equal((await dates()).filter((at) => at?.startsWith(day(2))).length, 0, 'moving a moved occurrence replaces its one-off date');
  equal((await dates()).filter((at) => at?.startsWith(day(0))).length, 1, 'and puts it on the new day');
}

// ── groups: the ungrouped invariant ───────────────────────────────────────────

{
  const db = openDb();
  const work = await createGroup(db, { name: 'Deep work' });
  const admin = await createGroup(db, { name: 'Admin' });
  equal([work.sortOrder, admin.sortOrder], [1, 2], 'new groups sort after existing ones');

  const bare = await createNode(db, { title: 'No group' });
  equal(bare.groupIds, ['g-ungrouped'], 'a node with no groups sits in ungrouped');

  await setNodeGroups(db, bare.id, [work.id, admin.id]);
  equal((await getNode(db, bare.id))?.groupIds.sort(), [admin.id, work.id].sort(), 'real groups replace ungrouped');

  await setNodeGroups(db, bare.id, []);
  equal((await getNode(db, bare.id))?.groupIds, ['g-ungrouped'], 'clearing groups returns to ungrouped');

  await setNodeGroups(db, bare.id, [work.id]);
  await deleteGroup(db, work.id);
  equal((await getNode(db, bare.id))?.groupIds, ['g-ungrouped'], 'deleting a node\'s only group restores ungrouped');
  await throws(() => deleteGroup(db, 'g-ungrouped'), 'the ungrouped group cannot be deleted');
  equal((await listGroups(db)).map((g) => g.name), ['ungrouped', 'Admin'], 'group list after deletes');
}

// ── nodes ─────────────────────────────────────────────────────────────────────

{
  const db = openDb();
  const node = await createNode(db, { title: 'Write intro', plannedStartAt: '2026-03-02T09:00:00', importanceLevel: 1, subTaskTitles: ['outline', 'draft'] });
  equal([node.subTotal, node.subDone, node.importanceLevel], [2, 0, 1], 'subtasks and importance on create');

  const [first] = await listSubTasks(db, node.id);
  await setSubTaskCompleted(db, first.id, true);
  equal((await getNode(db, node.id))?.subDone, 1, 'completing a subtask updates the count');

  await updateNode(db, node.id, { title: 'Write the intro', isPinned: true, dueAt: '2026-03-10' });
  const edited = await getNode(db, node.id);
  equal([edited?.title, edited?.isPinned, edited?.dueAt], ['Write the intro', true, '2026-03-10'], 'patch applies only given fields');
  equal(edited?.plannedStartAt, '2026-03-02T09:00:00', 'untouched fields survive a patch');
  await updateNode(db, node.id, { dueAt: null });
  equal((await getNode(db, node.id))?.dueAt, null, 'null clears a field');

  await createNode(db, { title: 'Other day', plannedStartAt: '2026-03-05' });
  await createNode(db, { title: 'Unscheduled' });
  equal((await listNodes(db, { plannedFrom: '2026-03-02', plannedTo: '2026-03-02' })).map((n) => n.title), ['Write the intro'], 'date filter matches datetime and date-only values');
  equal((await listNodes(db)).map((n) => n.title), ['Write the intro', 'Other day', 'Unscheduled'], 'unscheduled nodes sort last');

  await setNodeCompleted(db, node.id, true);
  await setNodeCompleted(db, node.id, true);
  const logs = async () => (await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM productivity_logs'))[0].n;
  equal([(await getNode(db, node.id))?.isCompleted, await logs()], [true, 1], 'completing twice logs once');
  await setNodeCompleted(db, node.id, false);
  equal([(await getNode(db, node.id))?.actualCompletedAt, await logs()], [null, 0], 'un-completing clears the timestamp and the log');

  const other = await createNode(db, { title: 'Blocked' });
  await addEdge(db, { projectId: 'p', sourceId: node.id, targetId: other.id });
  equal((await listEdges(db, 'p')).length, 1, 'dependency edge stored');
  await addSubTask(db, node.id, 'extra');
  await deleteNode(db, node.id);
  equal([(await listEdges(db)).length, (await listSubTasks(db, node.id)).length], [0, 0], 'deleting a node cascades edges and subtasks');
  equal((await db.select('SELECT * FROM node_groups WHERE node_id = ?', [node.id])).length, 0, 'deleting a node cascades group links');
}

// ── pools ─────────────────────────────────────────────────────────────────────

{
  const db = openDb();
  const task = await createNode(db, { title: 'Task' });
  equal(task.pool, 'now', 'new nodes default to the now pool');
  equal((await createNode(db, { title: 'Chosen id', id: 'chosen-id' })).id, 'chosen-id', 'a caller-chosen id is used for the new row');
  const parked = await createNode(db, { title: 'Parked', pool: 'someday' });
  equal(parked.pool, 'someday', 'a pool can be chosen on create');
  await updateNode(db, task.id, { pool: 'later' });
  equal((await getNode(db, task.id))?.pool, 'later', 'a pool can be changed');
  const first = await createNode(db, { title: 'First' });
  const second = await createNode(db, { title: 'Second' });
  equal([first.sortOrder, second.sortOrder], [null, null], 'a new node has no manual order');
  await setNodeOrder(db, [second.id, first.id]);
  equal([(await getNode(db, second.id))?.sortOrder, (await getNode(db, first.id))?.sortOrder], [1, 2], 'setNodeOrder numbers the ids in the given order');
  equal((await createNode(db, { title: 'Ranked', sortOrder: 7.5 })).sortOrder, 7.5, 'a sort order can be set on create');
  await throws(() => updateNode(db, task.id, { pool: 'grill' as never }), 'the CHECK rejects a retired pool');
}

// 0010: five pools collapse into three; only former Grill tasks keep their ranking.
{
  const sqlite = new DatabaseSync(':memory:');
  const run = (name: string) => sqlite.exec(readFileSync(new URL(`../../migrations/planner/${name}.sql`, import.meta.url), 'utf8'));
  ['0001_init', '0002_pools', '0003_freezer', '0004_grill', '0005_grill_order', '0006_sprints', '0007_routine_archive', '0008_icons', '0009_arc_order'].forEach(run);
  const insert = sqlite.prepare("INSERT INTO nodes (id, title, pool, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, '2026-01-01', '2026-01-01')");
  for (const [pool, order] of [['inbox', null], ['grill', 1], ['hot', 3], ['cold', null], ['freezer', 2]] as const) insert.run(pool, pool, pool, order);
  run('0010_now_later_someday');
  const rows = sqlite.prepare('SELECT id, pool, sort_order AS sortOrder FROM nodes ORDER BY id').all().map((row) => ({ ...row }));
  equal(rows, [
    { id: 'cold', pool: 'someday', sortOrder: null },
    { id: 'freezer', pool: 'someday', sortOrder: null },
    { id: 'grill', pool: 'now', sortOrder: 1 },
    { id: 'hot', pool: 'later', sortOrder: null },
    { id: 'inbox', pool: 'now', sortOrder: null },
  ], 'inbox + grill → now (grill ranked), hot → later, cold + freezer → someday');
}

// ── routines & node generation ────────────────────────────────────────────────

{
  const db = openDb();
  const group = await createGroup(db, { name: 'Health' });
  const fields: RoutineFields = {
    title: 'Run', nodeType: 'task', projectId: null, importanceLevel: 0, groupIds: [group.id],
    rules: [rule({ freq: 'daily', startDate: localDateKey(), endCount: 5, startTime: '07:30', durationMinutes: 45 })],
  };
  const routine = await createRoutine(db, fields);
  const generated = await listNodes(db, { routineId: routine.id });
  equal(generated.length, 5, 'creating a routine generates its nodes');
  equal(generated[0].plannedStartAt, `${localDateKey()}T07:30:00`, 'timed rules produce local datetimes');
  equal([generated[0].estimatedDurationMinutes, generated[0].isRoutine, generated[0].groupIds], [45, true, [group.id]], 'generated nodes copy duration and groups');

  equal(await generateRoutineNodes(db, routine.id, localDateKey(), shiftDays(400)), 0, 'generation is idempotent');
  equal(await fillMissingRoutineNodes(db), 0, 'startup top-up creates nothing when complete');

  await setNodeCompleted(db, generated[0].id, true);
  equal((await routineCompletedCounts(db))[routine.id], 1, 'completed counts per routine');
  await updateRoutine(db, routine.id, { ...fields, rules: [rule({ freq: 'daily', startDate: localDateKey(), endCount: 3, startTime: '07:30' })] });
  const rebuilt = await listNodes(db, { routineId: routine.id });
  equal(rebuilt.length, 3, 'editing rules rebuilds future nodes (completed one kept, 2 regenerated)');
  equal(rebuilt.filter((n) => n.isCompleted).length, 1, 'regeneration keeps completed history');
  equal((await getRoutine(db, routine.id))?.rules.length, 1, 'rules are replaced, not duplicated');

  await setRoutineArchived(db, routine.id, true);
  equal((await listNodes(db, { routineId: routine.id })).map((n) => n.isCompleted), [true], 'archiving drops upcoming nodes and keeps completed history');
  equal(await fillMissingRoutineNodes(db), 0, 'a top-up generates nothing for an archived routine');
  await setRoutineArchived(db, routine.id, false);
  equal((await listNodes(db, { routineId: routine.id })).length, 3, 'unarchiving brings the upcoming nodes back');

  // Manual rules spawn regardless of the date window.
  const manual = await createRoutine(db, { ...fields, title: 'Office hours', groupIds: [], rules: [rule({ freq: 'manual', startDate: '2026-01-15', startTime: '15:00' })] });
  equal((await listNodes(db, { routineId: manual.id })).map((n) => n.plannedStartAt), ['2026-01-15T15:00:00'], 'a past manual date still spawns its node');

  // cancelException: skipped date comes back.
  const skipDate = shiftDays(2);
  const skipping = await createRoutine(db, { ...fields, title: 'Skippy', groupIds: [], rules: [rule({ freq: 'daily', startDate: localDateKey(), endCount: 4, exceptions: [skipDate] })] });
  equal((await listNodes(db, { routineId: skipping.id })).length, 3, 'an exception date gets no node');
  await cancelException(db, skipping.id, skipDate);
  equal((await listNodes(db, { routineId: skipping.id })).length, 4, 'cancelling an exception restores the node');
  equal((await getRoutine(db, skipping.id))?.rules[0].exceptions, [], 'and clears it from the rule');

  await regenerateRoutineNodes(db, skipping.id);
  equal((await listNodes(db, { routineId: skipping.id })).length, 4, 'regenerating is stable');

  await deleteRoutine(db, routine.id);
  const left = await listNodes(db, { routineId: routine.id });
  equal(left.length, 0, 'deleting a routine removes its incomplete nodes');
  const survivor = (await listNodes(db)).find((n) => n.isCompleted);
  equal([survivor?.isRoutine, survivor?.routineId], [true, null], 'completed nodes survive with routine_id cleared');
}

// ── sessions ──────────────────────────────────────────────────────────────────

{
  const db = openDb();
  const thesis = await createProject(db, { name: 'Thesis', colorHex: '#8b82be' });
  const chapter = await createProject(db, { name: 'Chapter 1', parentId: thesis.id });
  const location = await createLocation(db, 'Home Desk');
  const date = localDateKey();
  equal(await generateSessionTitle(db, location.id, date), `${date.replace(/-/g, '')}-home-desk`, 'title is date + location slug');

  const session = await createSession(db, location.id, date);
  equal(session.status, 'planned', 'new sessions are planned');
  equal((await createSession(db, location.id, date)).title.endsWith('-01'), true, 'a repeat title gets a -01 suffix');

  const done = await createNode(db, { title: 'Already done' });
  await setNodeCompleted(db, done.id, true);
  const task = await createNode(db, { title: 'Draft', projectId: chapter.id });
  await addNodesToSession(db, session.id, [done.id, task.id]);
  await startSession(db, session.id);
  equal((await listSessionNodes(db, session.id)).map((n) => n.title), ['Draft'], 'starting drops nodes completed elsewhere');
  equal((await getActiveSession(db))?.id, session.id, 'the started session is the active one');

  await startNode(db, session.id, task.id);
  await finishNode(db, session.id, task.id);
  const [finished] = await listSessionNodes(db, session.id);
  equal([finished.status, (finished.totalMinutes ?? -1) >= 0, finished.rootName], ['done', true, 'Thesis'], 'finishing records minutes and names the top-level project');
  equal((await getNode(db, task.id))?.isCompleted, true, 'finishing completes the planner node');
  equal((await db.select<{ n: number }[]>('SELECT COUNT(*) AS n FROM productivity_logs WHERE node_id = ?', [task.id]))[0].n, 1, 'and logs the completion');

  const lecture = await createNode(db, { title: 'Lecture', nodeType: 'event' });
  const third = await createNode(db, { title: 'Essay' });
  await throws(() => addNodesToSession(db, session.id, [third.id, lecture.id]), 'an event cannot be added to a session');
  equal((await listSessionNodes(db, session.id)).map((n) => n.title), ['Draft'], 'and the rejected batch added nothing, not even its tasks');

  const second = await createNode(db, { title: 'Reading' });
  await addNodesToSession(db, session.id, [second.id]);
  await startNode(db, session.id, second.id);
  await markNodeIncomplete(db, session.id, second.id);
  await endSession(db, session.id, 'completed');
  equal((await getActiveSession(db)), null, 'ending clears the active session');
  equal((await listSessionNodes(db, session.id)).map((n) => n.status), ['done', 'incomplete'], 'finished nodes list after queue order');
  await db.execute('UPDATE session_nodes SET total_minutes = 25 WHERE node_id = ?', [task.id]);
  equal((await rootBreakdown(db, date, date)).filter((row) => row.rootName === 'Thesis').map((row) => row.totalMinutes), [25], 'time in a subproject rolls up to its top-level project');

  await deleteSession(db, session.id);
  equal((await db.select('SELECT * FROM session_nodes WHERE session_id = ?', [session.id])).length, 0, 'deleting a session cascades its nodes');
}

// ── what the planner shows before the reload matches what the SQL does ────────

{
  const db = openDb();
  const project = await createProject(db, { name: 'Thesis' });
  const group = await createGroup(db, { name: 'Lab' });
  await createRoutine(db, { title: 'Gym', nodeType: 'task', projectId: null, importanceLevel: 0, groupIds: [], rules: [rule({ freq: 'daily', startDate: shiftDays(0), endCount: 2 })] });
  const read = async (): Promise<PlannerData> => ({
    projects: await listProjects(db), groups: await listGroups(db), nodes: await listNodes(db), edges: await listEdges(db),
    routines: [], routineDoneCounts: await routineCompletedCounts(db),
  });
  /** Times differ by the milliseconds between the two; order is the reload's business. */
  const comparable = ({ nodes, edges, routineDoneCounts }: PlannerData) => ({
    nodes: nodes
      .map((node) => ({ ...node, createdAt: '', updatedAt: '', actualCompletedAt: node.actualCompletedAt !== null, groupIds: [...node.groupIds].sort() }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    edges, routineDoneCounts,
  });
  const now = new Date().toISOString();
  async function matches(message: string, write: () => Promise<unknown>, apply: (data: PlannerData) => PlannerData): Promise<void> {
    const expected = apply(await read());
    await write();
    equal(comparable(expected), comparable(await read()), `optimistic: ${message}`);
  }

  const plain = { id: 'n-plain', title: 'Plain' };
  const full = {
    id: 'n-full', title: 'Full', nodeType: 'event' as const, pool: 'later' as const, projectId: project.id, plannedStartAt: '2026-03-02T09:00:00', dueAt: '2026-03-04',
    estimatedDurationMinutes: 30, importanceLevel: 1 as const, groupIds: [group.id, 'g-ungrouped', group.id], subTaskTitles: ['a', 'b'],
  };
  await matches('add a plain task', () => createNode(db, plain), (data) => withNodeAdded(data, plain, now));
  await matches('add with every field', () => createNode(db, full), (data) => withNodeAdded(data, full, now));
  const patch = { title: 'Renamed', pool: undefined, dueAt: null, isPinned: true };
  await matches('edit', () => updateNode(db, 'n-full', patch), (data) => withNodeEdited(data, 'n-full', patch, now));
  await matches('reorder', () => setNodeOrder(db, ['n-full', 'n-plain']), (data) => withNodeOrder(data, ['n-full', 'n-plain'], now));
  const routineNode = (await listNodes(db)).find((node) => node.isRoutine);
  if (!routineNode) throw new Error('planner check failed: the routine made no nodes');
  for (const id of ['n-plain', routineNode.id]) {
    for (const isCompleted of [true, true, false]) {
      await matches(`completed=${isCompleted}`, () => setNodeCompleted(db, id, isCompleted), (data) => withNodeCompleted(data, id, isCompleted, now));
    }
  }
  await setNodeCompleted(db, routineNode.id, true);
  await matches('delete a finished routine task', () => deleteNode(db, routineNode.id), (data) => withNodeRemoved(data, routineNode.id));
  await addEdge(db, { projectId: project.id, sourceId: 'n-full', targetId: 'n-plain' });
  await matches('delete a task with a dependency', () => deleteNode(db, 'n-plain'), (data) => withNodeRemoved(data, 'n-plain'));
}

console.log('planner data layer: all checks passed');
