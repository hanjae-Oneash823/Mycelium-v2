import { formatBytes, totalBytes, type VaultUsage } from '../../vault/vaultSize';

const KINDS: ReadonlyArray<{ key: keyof VaultUsage; label: string; color: string }> = [
  { key: 'notes', label: 'Notes', color: 'var(--usage-notes)' },
  { key: 'canvases', label: 'Canvases', color: 'var(--usage-canvases)' },
  { key: 'pdfs', label: 'PDFs', color: 'var(--usage-pdfs)' },
  { key: 'attachments', label: 'Attachments', color: 'var(--usage-attachments)' },
  { key: 'other', label: 'Other', color: 'var(--fg-faint)' },
];

/** What takes up space in the vault: one bar split by kind, with every size spelled out below it. */
export function VaultUsageBar({ usage }: { usage: VaultUsage }) {
  const total = totalBytes(usage);
  const percent = (bytes: number) => (total === 0 ? 0 : Math.round((bytes / total) * 100));
  return (
    <div className="w-full">
      <div aria-hidden className="flex h-3 gap-0.5">
        {KINDS.filter(({ key }) => usage[key] > 0).map(({ key, label, color }) => (
          // The minimum keeps a tiny kind visible next to a huge one.
          <div
            key={key}
            title={`${label}: ${formatBytes(usage[key])} (${percent(usage[key])}%)`}
            className="min-w-[3px] basis-0"
            style={{ flexGrow: usage[key] / total, backgroundColor: color }}
          />
        ))}
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-sm text-fg-muted">
        {KINDS.map(({ key, label, color }) => (
          <li key={key} className="flex items-center gap-1.5">
            <span aria-hidden className="h-2 w-2 shrink-0" style={{ backgroundColor: color }} />
            {label}
            <span className="tabular-nums text-fg-prominent">{formatBytes(usage[key])}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
