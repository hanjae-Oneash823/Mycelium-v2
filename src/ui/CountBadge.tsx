const SIZE_CLASSES = {
  md: { box: 'h-5 min-w-5', fontSize: 'var(--font-size-xs)' },
  sm: { box: 'h-4 min-w-4', fontSize: 'var(--font-size-2xs)' },
} as const;

const TONE_CLASSES = {
  green: 'bg-accent-neon-green text-on-accent',
  orange: 'bg-[color:var(--accent-trash)] text-on-accent',
  white: 'bg-white text-black',
} as const;

interface CountBadgeProps {
  /** A number, or preformatted text such as a byte size. */
  count: number | string;
  /** `md` matches the sticky-board badge; `sm` is for dense rows (the file tree). */
  size?: keyof typeof SIZE_CLASSES;
  /** Green by default; the trash bin is orange, the footer's vault size white. */
  tone?: keyof typeof TONE_CLASSES;
  /** Extra layout classes from the caller (margins, alignment) — the badge's
   *  own look stays fixed so every count in the app reads the same. */
  className?: string;
}

/** A count in a small solid neon-green square — the sticky-board badge in
 *  SidebarNav and the per-folder note counts in FolderTree share this so both
 *  read as the same kind of number. */
export function CountBadge({ count, size = 'md', tone = 'green', className = '' }: CountBadgeProps) {
  const { box, fontSize } = SIZE_CLASSES[size];
  return (
    <span
      className={`flex ${box} shrink-0 items-center justify-center ${TONE_CLASSES[tone]} px-1 font-bold tabular-nums ${className}`}
      style={{ fontSize }}
    >
      {count}
    </span>
  );
}
