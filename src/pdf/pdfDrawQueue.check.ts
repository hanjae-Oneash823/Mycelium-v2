// Run: npx tsx src/pdf/pdfDrawQueue.check.ts — asserts draw order, overlap and cancelling.
import { DRAW_NEARBY, DRAW_THUMBNAIL, DRAW_VISIBLE, queueDraw, refreshDrawQueue } from './pdfDrawQueue';

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}
function eq(actual: unknown, expected: unknown): void {
  check(JSON.stringify(actual) === JSON.stringify(expected), `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const started: string[] = [];
const last = () => started[started.length - 1];

function draw(name: string, urgency: Parameters<typeof queueDraw>[0]) {
  let finish = () => {};
  const done = new Promise<void>((resolve) => { finish = resolve; });
  const cancel = queueDraw(urgency, () => {
    started.push(name);
    return done;
  });
  return { finish, cancel };
}

// Queued least urgent first; only the most urgent starts.
const thumb = draw('thumb', () => DRAW_THUMBNAIL);
const near = draw('near', () => DRAW_NEARBY);
const visible = draw('visible', () => DRAW_VISIBLE);
const visible2 = draw('visible2', () => DRAW_VISIBLE);
await settle();
eq(started, ['visible']);
visible.finish();
await settle();
eq(started, ['visible', 'visible2']);
visible2.finish();
await settle();
eq(started, ['visible', 'visible2', 'near']);

// A visible page starts alongside a running nearby one; cancelling it frees the slot, once.
const urgent = draw('urgent', () => DRAW_VISIBLE);
const urgent2 = draw('urgent2', () => DRAW_VISIBLE);
await settle();
eq(last(), 'urgent');
urgent.cancel();
await settle();
eq(last(), 'urgent2');
const blocked = draw('blocked', () => DRAW_VISIBLE);
urgent.finish();
await settle();
eq(last(), 'urgent2');
blocked.cancel();
urgent2.finish();
await settle();
check(!started.includes('blocked'), 'blocked started too early');

// A waiting page that scrolls into view is let past the running nearby one.
let isOnScreen = false;
const scrolled = draw('scrolled', () => (isOnScreen ? DRAW_VISIBLE : DRAW_NEARBY));
await settle();
check(!started.includes('scrolled'), 'scrolled started too early');
isOnScreen = true;
refreshDrawQueue();
await settle();
eq(last(), 'scrolled');

scrolled.finish();
near.finish();
await settle();
eq(last(), 'thumb');
thumb.finish();
console.log('pdfDrawQueue ok');
