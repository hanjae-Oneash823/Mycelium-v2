import { Fragment, useCallback, useEffect, useState, type CSSProperties } from 'react';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { Check, Database, Warning } from '@phosphor-icons/react';
import { backupDate, DAY_MS } from '../../backup/backupDate';
import { backUpNow, readDataOverview, restoreBackup, type DataBackup, type DataOverview, type DataStore, type StoreId } from '../../backup/dataBackups';
import { ICON_SIZE } from '../../design/icons';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { TextButton } from '../../ui/controls';
import { formatBytes } from '../../vault/vaultSize';
import { useHeightGlide } from './reviewMotion';
import { SettingGroup, SettingRow } from './SettingRow';

const STORES: Record<StoreId, { label: string; one: string; many: string }> = {
  planner: { label: 'Planner', one: 'task', many: 'tasks' },
  health: { label: 'Health', one: 'entry', many: 'entries' },
  sticky: { label: 'Sticky notes', one: 'note', many: 'notes' },
  usage: { label: 'App usage', one: 'event', many: 'events' },
};
const FILES = [
  { name: 'planner.sqlite', holds: 'Planner' },
  { name: 'health.sqlite', holds: 'Health' },
  { name: 'usage.sqlite', holds: 'App usage' },
  { name: 'index.sqlite', holds: 'Sticky notes, workspaces, search index' },
];
const STORE_ORDER = Object.keys(STORES) as StoreId[];

/** Daily is the norm, so it goes without saying. */
const KINDS: Record<DataBackup['kind'], string> = { daily: '', manual: 'Made by you', 'before-restore': 'Before a restore' };

/** Two missed days: one can be a day the app wasn't opened. */
const OVERDUE_MS = 2 * DAY_MS;
/** Backups listed before "Show all". */
const SHORT_LIST = 3;
/** Rows past this one come in together. */
const LAST_STAGGERED_ROW = 10;

const inOrder = (stores: readonly DataStore[]) => STORE_ORDER.flatMap((id) => stores.filter((store) => store.id === id));
const counted = ({ id, count }: DataStore) => `${count.toLocaleString()} ${count === 1 ? STORES[id].one : STORES[id].many}`;

export function DataSection({ vaultRoot }: { vaultRoot: string }) {
  const [overview, setOverview] = useState<DataOverview | null>(null);
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);
  /** Picked, waiting for the confirmation. */
  const [target, setTarget] = useState<DataBackup | null>(null);
  const [isShowingAll, setIsShowingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { outerRef, innerRef } = useHeightGlide();

  const fail = useCallback((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)), []);
  const refresh = useCallback(() => readDataOverview(vaultRoot).then(setOverview), [vaultRoot]);
  useEffect(() => {
    refresh().catch(fail);
  }, [refresh, fail]);

  async function work(kind: 'backup' | 'restore', action: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (reason: unknown) {
      fail(reason);
    }
    // Also after a failure: a restore may have made its safety backup before stopping.
    await refresh().catch(fail);
    setBusy(null);
  }

  function confirmRestore(backup: DataBackup) {
    setTarget(null);
    void work('restore', () => restoreBackup(vaultRoot, backup.id));
  }

  const now = Date.now();
  const dataFolder = `${vaultRoot}/.auxin`;
  const backups = overview?.backups ?? [];
  return (
    <>
      <SettingGroup>
        <div className="border border-border-strong">
          <div className="flex items-center gap-3 border-b border-border bg-border-subtle px-4 py-3 text-[var(--fg-full)]">
            <Database size={ICON_SIZE.lg} className="shrink-0" />
            <h3 className="min-w-0 flex-1 truncate text-xl font-semibold">Your data</h3>
            {overview && <LastBackup time={backups[0]?.created_ms ?? null} now={now} />}
          </div>
          <div className="px-4 [&>[data-setting-row]:last-child]:border-b-0">
            <SettingRow
              label="Location"
              description={dataFolder}
              keywords="database sqlite file path folder finder"
              below={
                <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-4 text-sm">
                  {FILES.map(({ name, holds }) => (
                    <Fragment key={name}>
                      <dt className="text-fg-prominent">{name}</dt>
                      <dd className="text-fg-faint">{holds}</dd>
                    </Fragment>
                  ))}
                </dl>
              }
              isTopAligned
            >
              {/* The folder is hidden in Finder; pointing at a file inside opens it. */}
              <TextButton onClick={() => void revealItemInDir(`${dataFolder}/${FILES[0].name}`).catch(fail)}>Show in Finder</TextButton>
            </SettingRow>
            <SettingRow
              label="Stored in the app"
              description="This isn't in your notes, so it can't be rebuilt from them. Backups cover all of it."
              keywords="database sqlite workspaces planner tasks health habits sleep sticky notes usage size"
              isStacked
            >
              {overview && <StoreTiles overview={overview} />}
            </SettingRow>
            <SettingRow
              label="Backups"
              description="Made daily. The last 7 are kept, plus any you make yourself."
              keywords="back up save copy daily restore recover undo folder location finder"
              error={error}
            >
              <TextButton isDisabled={busy !== null || !overview?.stores.length} onClick={() => void work('backup', () => backUpNow(vaultRoot))}>
                {busy === 'backup' ? 'Backing up…' : busy === 'restore' ? 'Restoring…' : 'Back up now'}
              </TextButton>
              {overview && backups.length > 0 && (
                <div ref={outerRef} className="w-full">
                  <div ref={innerRef}>
                    <ul>
                      {(isShowingAll ? backups : backups.slice(0, SHORT_LIST)).map((backup, index) => (
                        <BackupRow key={backup.id} backup={backup} index={index} now={now} isDisabled={busy !== null} onRestore={() => setTarget(backup)} />
                      ))}
                    </ul>
                    <div className="-ml-1 mt-1 flex gap-2">
                      {backups.length > SHORT_LIST && (
                        <TextButton isPlain onClick={() => setIsShowingAll(!isShowingAll)}>{isShowingAll ? 'Show fewer' : `Show all ${backups.length}`}</TextButton>
                      )}
                      <TextButton isPlain onClick={() => void revealItemInDir(overview.folder).catch(fail)}>Show backups in Finder</TextButton>
                    </div>
                  </div>
                </div>
              )}
            </SettingRow>
          </div>
        </div>
      </SettingGroup>
      {target && (
        <ConfirmDialog
          message={`Go back to ${backupDate(target.created_ms, now)}? ${inOrder(target.stores).map(({ id }) => STORES[id].label).join(', ')} and workspaces will be replaced; what you have now is backed up first. The window reloads, and running chats and terminals stop.`}
          confirmLabel="restore"
          onCancel={() => setTarget(null)}
          onConfirm={() => confirmRestore(target)}
        />
      )}
    </>
  );
}

function LastBackup({ time, now }: { time: number | null; now: number }) {
  const isOverdue = time === null || now - time > OVERDUE_MS;
  const Icon = isOverdue ? Warning : Check;
  return (
    <span className={`flex shrink-0 items-center gap-1.5 text-sm ${isOverdue ? 'text-accent-warning' : 'text-fg-prominent'}`}>
      <Icon size={ICON_SIZE.sm} weight="bold" />
      {time === null ? 'Not backed up' : `Backed up ${backupDate(time, now).replace(/^(Today|Yesterday)/, (day) => day.toLowerCase())}`}
    </span>
  );
}

/** One tile per kind of data. */
function StoreTiles({ overview }: { overview: DataOverview }) {
  return (
    <div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-1.5">
        {inOrder(overview.stores).map((store) => (
          <div key={store.id} className="flex flex-col border border-border px-3 py-2">
            <dt className="text-sm text-fg-muted">{STORES[store.id].label}</dt>
            <dd className="text-xl font-semibold tabular-nums text-[var(--fg-full)]">{store.count.toLocaleString()}</dd>
            <dd className="text-sm text-fg-faint">
              {store.count === 1 ? STORES[store.id].one : STORES[store.id].many}
              {store.size !== null && ` · ${formatBytes(store.size)}`}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-sm text-fg-faint">Your workspaces are backed up too. The search index ({formatBytes(overview.index_size)}) isn't, since it's made from your files.</p>
    </div>
  );
}

interface BackupRowProps {
  backup: DataBackup;
  index: number;
  now: number;
  isDisabled: boolean;
  onRestore: () => void;
}

function BackupRow({ backup, index, now, isDisabled, onRestore }: BackupRowProps) {
  const date = backupDate(backup.created_ms, now);
  return (
    <li className="review-row flex items-center gap-3 py-0.5 text-sm" style={{ '--row': Math.min(index, LAST_STAGGERED_ROW) } as CSSProperties}>
      <span className="shrink-0 tabular-nums text-fg-prominent" title={inOrder(backup.stores).map(counted).join(' · ')}>{date}</span>
      <span className="truncate text-fg-muted">{KINDS[backup.kind]}</span>
      <span aria-hidden className="h-px min-w-4 flex-1 bg-border-subtle" />
      <TextButton isPlain isDisabled={isDisabled} label={`Restore ${date}`} onClick={onRestore}>Restore</TextButton>
    </li>
  );
}
