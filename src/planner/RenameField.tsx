import { useRef, useState } from 'react';

/** A project's name being edited in its row: Enter or leaving the field saves, Escape cancels (null). */
export function RenameField({ name, onCommit }: { name: string; onCommit: (name: string | null) => void }) {
  const [draft, setDraft] = useState(name);
  /** Enter and Escape unmount the field, which can also fire blur: only the first of the two counts. */
  const isSettled = useRef(false);
  const settle = (value: string | null) => {
    if (isSettled.current) return;
    isSettled.current = true;
    onCommit(value);
  };
  return (
    <input
      autoFocus
      value={draft}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => settle(draft)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) settle(draft);
        if (event.key === 'Escape') settle(null);
      }}
      aria-label="Project name"
      className="min-w-0 flex-1 border-b border-border-strong bg-transparent text-fg-prominent outline-none"
    />
  );
}
