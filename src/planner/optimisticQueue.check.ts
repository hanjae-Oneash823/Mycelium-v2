// Run: node --experimental-strip-types --no-warnings src/planner/optimisticQueue.check.ts
import { createOptimisticQueue } from './optimisticQueue.ts';

function eq(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
}

interface Data { items: string[]; other: string[] }

/** A fake database whose writes and reads wait to be released. */
function setup() {
  let db: Data = { items: [], other: ['x'] };
  let shown: Data = { items: [], other: [] };
  let reads = 0;
  const gates: (() => void)[] = [];
  const gate = () => new Promise<void>((resolve) => { gates.push(resolve); });
  const queue = createOptimisticQueue<Data>(shown, (data) => { shown = data; });
  const add = (item: string, options: { fails?: boolean; isHidden?: boolean } = {}) => queue.run({
    write: async () => {
      await gate();
      if (options.fails) throw new Error(`no ${item}`);
      db = { ...db, items: [...db.items, item] };
    },
    read: async () => {
      reads += 1;
      const snapshot = structuredClone(db);
      await gate();
      return snapshot;
    },
    apply: options.isHidden ? undefined : (data) => ({ ...data, items: [...data.items, item] }),
  });
  const release = async () => {
    gates.shift()?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { add, release, queue, items: () => shown.items, other: () => shown.other, reads: () => reads };
}

{ // Shown at once; an edit made while a reload is running survives that reload.
  const t = setup();
  const a = t.add('a');
  eq(t.items(), ['a'], 'shown before the write');
  await t.release(); // the first turn only starts the write
  await t.release();
  eq(t.reads(), 1, 'the reload after a is running');
  const b = t.add('b');
  eq(t.items(), ['a', 'b'], 'b shown during the reload');
  await t.release();
  eq(t.items(), ['a', 'b'], 'the older reload keeps b');
  const other = t.other();
  await t.release();
  await t.release();
  await Promise.all([a, b]);
  eq(t.items(), ['a', 'b'], 'both saved');
  eq(t.other() === other, true, 'unchanged data keeps its identity');
}

{ // A burst reloads once.
  const t = setup();
  const all = Promise.all([t.add('a'), t.add('b'), t.add('c')]);
  for (let i = 0; i < 6; i += 1) await t.release();
  await all;
  eq([t.items(), t.reads()], [['a', 'b', 'c'], 1], 'burst');
}

{ // A failed write is taken back alone, reported to its caller, and doesn't block the next one.
  const t = setup();
  const failed = t.add('bad', { fails: true }).then(() => 'saved', (error: Error) => error.message);
  const good = t.add('good');
  eq(t.items(), ['bad', 'good'], 'both shown');
  for (let i = 0; i < 3; i += 1) await t.release();
  eq(t.items(), ['good'], 'only the failed one is gone');
  for (let i = 0; i < 3; i += 1) await t.release();
  await good;
  eq([await failed, t.items()], ['no bad', ['good']], 'failure');
}

{ // A change with no in-memory version is in the data by the time it resolves, even with others waiting.
  const t = setup();
  let seen: string[] = [];
  const hidden = t.add('h', { isHidden: true }).then(() => { seen = t.items(); });
  const next = t.add('n');
  eq(t.items(), ['n'], 'hidden change not shown yet');
  for (let i = 0; i < 6; i += 1) await t.release();
  await Promise.all([hidden, next, t.queue.settled()]);
  eq(seen, ['h', 'n'], 'reloaded before resolving');
}

console.log('optimisticQueue: ok');
