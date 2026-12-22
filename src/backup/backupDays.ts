export const DAY_MS = 24 * 60 * 60 * 1000;

const startOfDay = (time: number): number => new Date(time).setHours(0, 0, 0, 0);

/** Whole calendar days between two moments. Rounded, because a daylight-saving day isn't 24 hours. */
const daysBetween = (from: number, to: number): number => Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS);

export const clockTime = (time: number): string =>
  new Date(time).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** "Today, 14:03", "Yesterday, 09:10", "Dec 3, 18:40"; with the year once it's another one. */
export function backupDate(time: number, now: number): string {
  const days = daysBetween(time, now);
  const isThisYear = new Date(time).getFullYear() === new Date(now).getFullYear();
  const day = days === 0 ? 'Today' : days === 1 ? 'Yesterday'
    : new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: isThisYear ? undefined : 'numeric' });
  return `${day}, ${clockTime(time)}`;
}

export interface BackupDay {
  label: string;
  /** The day's newest backup, if it has one. */
  latest: number | null;
}

/** The last `count` calendar days, oldest first. `times` are newest first. */
export function backupDays(times: readonly number[], now: number, count: number): BackupDay[] {
  return Array.from({ length: count }, (_, index) => {
    const ago = count - 1 - index;
    const date = new Date(now);
    date.setDate(date.getDate() - ago);
    return {
      label: ago === 0 ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'short' }),
      latest: times.find((time) => daysBetween(time, now) === ago) ?? null,
    };
  });
}
