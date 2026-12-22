// Runnable check: `node --experimental-strip-types src/backup/backupDays.check.ts`
import { backupDate, backupDays } from './backupDays.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`backup days check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const at = (month: number, day: number, hour: number, minute = 0, year = 2026) => new Date(year, month - 1, day, hour, minute).getTime();
const now = at(12, 22, 0, 30);

equal(backupDate(at(12, 22, 0, 5), now), 'Today, 00:05', 'just after midnight');
equal(backupDate(at(12, 21, 23, 50), now), 'Yesterday, 23:50', 'under an hour ago, but the day before');
equal(backupDate(at(12, 3, 18, 40), now), 'Dec 3, 18:40', 'earlier this year');
equal(backupDate(at(12, 3, 18, 40, 2025), now), 'Dec 3, 2025, 18:40', 'another year');

const days = backupDays([at(12, 21, 23), at(12, 21, 9), at(12, 19, 8)], now, 4);
equal(days.map(({ latest }) => latest), [at(12, 19, 8), null, at(12, 21, 23), null], 'newest backup of each day, gaps kept');
equal(days.map(({ label }) => label), ['Sat', 'Sun', 'Mon', 'Today'], 'oldest first, ending today');
console.log('backup days check ok');
