// Run: node --experimental-strip-types --no-warnings src/rag/quietTimers.check.ts
import { createQuietTimers } from './quietTimers.ts';

const ran: string[] = [];
const timers = createQuietTimers(100);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

timers.schedule('a', () => ran.push('a1'));
timers.schedule('gone', () => ran.push('gone'));
await wait(30);
timers.schedule('a', () => ran.push('a2')); // replaces a1 and restarts its wait
timers.cancel('gone');
if (ran.length > 0) throw new Error(`ran early: ${ran.join()}`);
await wait(300);
if (ran.join() !== 'a2') throw new Error(`expected only a2, got ${ran.join()}`);
timers.schedule('b', () => ran.push('b'));
timers.cancelAll();
await wait(200);
if (ran.join() !== 'a2') throw new Error(`cancelAll left ${ran.join()}`);
console.log('quietTimers: ok');
