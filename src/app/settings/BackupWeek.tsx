import { Check } from '@phosphor-icons/react';
import { backupDays, clockTime } from '../../backup/backupDays';
import { ICON_SIZE } from '../../design/icons';

const DAYS = 7; // as many daily backups as are kept (data_backup.rs)

/** The last week, one box per day: filled when that day has a backup, with the time of its newest. */
export function BackupWeek({ times, now }: { times: readonly number[]; now: number }) {
  return (
    <ol aria-label="Backups in the last 7 days" className="grid w-full grid-cols-7 gap-1">
      {backupDays(times, now, DAYS).map(({ label, latest }) => (
        <li key={label} className="min-w-0 text-center text-sm">
          <div
            className={`flex h-9 items-center justify-center border transition-colors duration-panel ease-panel ${
              latest === null ? 'border-dashed border-border text-fg-faint' : 'border-transparent bg-[var(--accent-status-dot)] text-bg'
            }`}
          >
            {latest !== null && <Check size={ICON_SIZE.sm} weight="bold" />}
          </div>
          <div className="mt-1 text-fg-prominent">{label}</div>
          <div className="tabular-nums text-fg-faint">{latest === null ? 'None' : clockTime(latest)}</div>
        </li>
      ))}
    </ol>
  );
}
