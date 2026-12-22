import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { Channel, invoke } from '@tauri-apps/api/core';
import { useSmoothWheelScroll } from '../../layout/useSmoothWheelScroll';
import { TextButton } from '../../ui/controls';
import { formatBytes, remeasureVault } from '../../vault/vaultSize';
import { slideRowsOut, useHeightGlide } from './reviewMotion';
import { SettingRow } from './SettingRow';

/** Rows past the visible ones come in together. */
const MAX_ENTER_STEPS = 9;

/** Mirror the Rust structs in src-tauri/src/commands/unused_attachments.rs. */
interface UnusedAttachment {
  path: string;
  size: number;
  in_chat: boolean;
}
interface TrashOutcome {
  /** The paths that were moved. */
  trashed: string[];
  skipped: number;
  errors: string[];
}

interface Review {
  files: UnusedAttachment[];
  isKeepingChatImages: boolean;
}

const countFiles = (count: number): string => `${count.toLocaleString()} ${count === 1 ? 'file' : 'files'}`;
const sizeOf = (files: UnusedAttachment[]): string => formatBytes(files.reduce((sum, { size }) => sum + size, 0));

function describeOutcome({ trashed, skipped }: TrashOutcome): string {
  const kept = skipped > 0 ? ` ${countFiles(skipped)} kept, in use or already gone.` : '';
  return `Moved ${countFiles(trashed.length)} to the Trash.${kept}`;
}

interface UnusedAttachmentsProps {
  vaultRoot: string;
  /** Wait before reading the vault, so a link typed just now is on disk. */
  settleMs: number;
}

/** Finds attachments nothing links to, lists them, and moves them to the Trash once you agree. */
export function UnusedAttachments(props: UnusedAttachmentsProps) {
  return (
    <SettingRow
      label="Unused attachments"
      description="Files in attachments folders that nothing in this vault links to. Files changed in the last hour are kept."
      keywords="delete remove clean up images orphan trash storage chat"
      isDanger
      isStacked
    >
      {/* Its own component, so it only scans while the row is shown (a search can hide it). */}
      <UnusedAttachmentsControl {...props} />
    </SettingRow>
  );
}

function UnusedAttachmentsControl({ vaultRoot, settleMs }: UnusedAttachmentsProps) {
  /** Null until the first scan is done. */
  const [unused, setUnused] = useState<UnusedAttachment[] | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [isTrashing, setIsTrashing] = useState(false);
  /** Files dealt with so far; null while the vault is checked once more. */
  const [doneCount, setDoneCount] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Only the newest scan may report. */
  const scanId = useRef(0);
  const listRef = useRef<HTMLUListElement>(null);
  const { outerRef, innerRef } = useHeightGlide();

  async function scan() {
    const id = ++scanId.current;
    try {
      await new Promise((resolve) => window.setTimeout(resolve, settleMs));
      if (id !== scanId.current) return;
      const files = await invoke<UnusedAttachment[]>('find_unused_attachments', { root: vaultRoot });
      if (id === scanId.current) setUnused(files);
    } catch (reason: unknown) {
      if (id === scanId.current) setError(String(reason));
    }
  }

  useEffect(() => {
    void scan();
    return () => {
      scanId.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per vault; `scan` only reads props
  }, [vaultRoot]);

  function startReview(files: UnusedAttachment[], isKeepingChatImages: boolean) {
    setMessage(null);
    setError(null);
    setReview({ files, isKeepingChatImages });
  }

  async function moveToTrash({ files, isKeepingChatImages }: Review) {
    setIsTrashing(true);
    setDoneCount(null);
    const onProgress = new Channel<number>();
    onProgress.onmessage = setDoneCount;
    try {
      const outcome = await invoke<TrashOutcome>('trash_unused_attachments', {
        root: vaultRoot,
        paths: files.map(({ path }) => path),
        keepChatImages: isKeepingChatImages,
        onProgress,
      });
      const gone = new Set(outcome.trashed);
      remeasureVault(); // the storage bar shrinks while the rows leave
      await slideRowsOut(listRef.current, gone);
      setMessage(describeOutcome(outcome));
      if (outcome.errors.length > 0) setError(`Couldn't move ${countFiles(outcome.errors.length)}. ${outcome.errors[0]}`);
      setUnused((current) => current?.filter(({ path }) => !gone.has(path)) ?? null);
      void scan();
    } catch (reason: unknown) {
      setError(String(reason));
    }
    setReview(null);
    setIsTrashing(false);
  }

  function retry() {
    setError(null);
    void scan();
  }

  const status = message ?? (unused?.length === 0 ? 'No unused attachments.' : null);
  return (
    <div ref={outerRef}>
      <div ref={innerRef} className="flex flex-col gap-3">
        {error && <p role="alert" className="text-sm text-accent-link-broken">{error}</p>}
        <p role="status" className="text-sm text-fg-muted empty:hidden">{status}</p>
        {review ? (
          <ReviewList listRef={listRef} review={review} isTrashing={isTrashing} doneCount={doneCount} onCancel={() => setReview(null)} onConfirm={() => void moveToTrash(review)} />
        ) : unused ? (
          unused.length > 0 && <DeleteButtons unused={unused} onPick={startReview} />
        ) : error ? (
          <div><TextButton onClick={retry}>Check again</TextButton></div>
        ) : (
          <p className="text-sm text-fg-muted">Checking…</p>
        )}
      </div>
    </div>
  );
}

function DeleteButtons({ unused, onPick }: { unused: UnusedAttachment[]; onPick: (files: UnusedAttachment[], isKeepingChatImages: boolean) => void }) {
  const outsideChats = unused.filter((file) => !file.in_chat);
  const options = [
    { label: 'Delete unused in notes', detail: 'Keeps images shown in your chats', files: outsideChats, isKeepingChatImages: true },
    { label: 'Delete all unused', detail: 'Chat images too', files: unused, isKeepingChatImages: false },
  ];
  return (
    <ul className="flex flex-col gap-0.5">
      {options.map(({ label, detail, files, isKeepingChatImages }) => (
        <li key={label} className="flex items-center gap-3 text-sm text-fg-muted">
          <span>
            {detail} · <span className="tabular-nums text-fg-prominent">{countFiles(files.length)}, {sizeOf(files)}</span>
          </span>
          <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />
          <TextButton isDanger isPlain isDisabled={files.length === 0} onClick={() => onPick(files, isKeepingChatImages)}>{label}</TextButton>
        </li>
      ))}
    </ul>
  );
}

/** The line under the list; it thickens and fills red while files are moved. */
function TrashProgress({ isActive, done, total }: { isActive: boolean; done: number | null; total: number }) {
  return (
    <div className="h-1">
      <div
        role={isActive ? 'progressbar' : undefined}
        aria-label={isActive ? 'Moving files to the Trash' : undefined}
        aria-valuemin={isActive ? 0 : undefined}
        aria-valuemax={isActive ? total : undefined}
        aria-valuenow={isActive && done !== null ? done : undefined}
        className={`overflow-hidden bg-border transition-[height] duration-panel ease-panel ${isActive ? 'h-full' : 'h-px'} ${
          isActive && done === null ? 'animate-pulse motion-reduce:animate-none' : ''
        }`}
      >
        <div
          className="h-full origin-left bg-accent-link-broken transition-transform duration-150 ease-linear motion-reduce:transition-none"
          style={{ transform: `scaleX(${isActive && done !== null ? done / total : 0})` }}
        />
      </div>
    </div>
  );
}

interface ReviewListProps {
  listRef: RefObject<HTMLUListElement | null>;
  review: Review;
  isTrashing: boolean;
  doneCount: number | null;
  onCancel: () => void;
  onConfirm: () => void;
}

function ReviewList({ listRef, review: { files }, isTrashing, doneCount, onCancel, onConfirm }: ReviewListProps) {
  useSmoothWheelScroll(listRef);
  const chatImages = files.filter((file) => file.in_chat).length;
  return (
    <div className="border border-border">
      <ul ref={listRef} aria-label="Files to delete" tabIndex={0} className="max-h-48 overflow-y-auto overflow-x-hidden px-3 py-2 text-sm text-fg-muted">
        {files.map(({ path, size, in_chat }, index) => (
          <li
            key={path}
            data-path={path}
            className="review-row flex gap-4 py-0.5"
            style={{ '--row': Math.min(index, MAX_ENTER_STEPS) } as CSSProperties}
          >
            <span className="min-w-0 flex-1 truncate" title={path}>{path}</span>
            {in_chat && <span className="shrink-0 text-fg-faint">in a chat</span>}
            <span className="w-16 shrink-0 text-right tabular-nums">{formatBytes(size)}</span>
          </li>
        ))}
      </ul>
      <TrashProgress isActive={isTrashing} done={doneCount} total={files.length} />
      <div className="flex flex-wrap items-center justify-end gap-2 px-3 py-2">
        <div className="mr-auto text-sm">
          <p className="tabular-nums text-fg-prominent">
            {!isTrashing && `${countFiles(files.length)} · ${sizeOf(files)}`}
            {isTrashing && (doneCount === null ? 'Checking once more…' : `${doneCount.toLocaleString()} of ${countFiles(files.length)}`)}
          </p>
          {chatImages > 0 && <p className="text-fg-muted">{countFiles(chatImages)} will disappear from your chats.</p>}
        </div>
        <TextButton isDisabled={isTrashing} onClick={onCancel}>Cancel</TextButton>
        <TextButton isDanger isDisabled={isTrashing} onClick={onConfirm}>
          {isTrashing ? 'Moving…' : `Move ${sizeOf(files)} to Trash`}
        </TextButton>
      </div>
    </div>
  );
}
