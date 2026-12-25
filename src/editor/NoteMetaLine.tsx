import { useEffect, useState } from 'react';
import { formatCount, formatRelativeTime, readingMinutes } from '../notes/noteStats';
import { LINE_TEXT_INSET_PX } from './extensions/theme';

/** "edited 5m ago" counts in minutes. */
const TICK_MS = 60_000;

export interface NoteMeta {
  /** Display folder ("A / B"), null to omit. */
  folder: string | null;
  /** ISO timestamp of the last modification. */
  modified: string | null;
  words: number | null;
}

/** "research / assays · edited 3h ago · 1,204 words · 6 min read" */
function metaParts({ folder, modified, words }: NoteMeta): string[] {
  return [
    folder,
    modified ? `edited ${formatRelativeTime(modified)}` : null,
    words !== null ? `${formatCount(words)} ${words === 1 ? 'word' : 'words'}` : null,
    words ? `${readingMinutes(words)} min read` : null,
  ].filter((part): part is string => Boolean(part));
}

/** The line under a note's title. Re-renders itself each minute so "edited 5m ago" keeps up while nothing else changes. */
export function NoteMetaLine({ meta }: { meta: NoteMeta }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  const parts = metaParts(meta);
  if (parts.length === 0) return null;
  return (
    // Lines up with body text (and so with the title's text).
    <p className="text-xs text-fg-faint" style={{ paddingLeft: LINE_TEXT_INSET_PX }}>
      {parts.join(' · ')}
    </p>
  );
}
