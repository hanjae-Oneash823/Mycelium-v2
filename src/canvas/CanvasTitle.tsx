import { titleFromPath } from '../vault/noteTitle';

interface CanvasTitleProps {
  path: string;
  isReadOnly: boolean;
  /** Renames the file; rejects when the name can't be used. */
  onRename: (newTitle: string) => Promise<void>;
}

/** The board's title row: the canvas's file name, renamed on Enter or blur
 *  (Escape reverts). Uncontrolled — a successful rename remounts the whole
 *  view, so the field only ever has to fall back to the current title. */
export function CanvasTitle({ path, isReadOnly, onRename }: CanvasTitleProps) {
  const currentTitle = titleFromPath(path);

  async function commit(input: HTMLInputElement) {
    const title = input.value.trim();
    if (!title || title === currentTitle) {
      input.value = currentTitle;
      return;
    }
    try {
      await onRename(title);
    } catch {
      // App.tsx already shows why in the sidebar's status line; just revert.
      input.value = currentTitle;
    }
  }

  return (
    <div className="shrink-0 border-b border-b-border-subtle bg-bg px-3 py-1.5">
      <input
        key={currentTitle}
        defaultValue={currentTitle}
        readOnly={isReadOnly}
        placeholder="untitled"
        aria-label="Canvas title (renames the file)"
        onBlur={(event) => void commit(event.currentTarget)}
        onKeyDown={(event) => {
          // Enter/Escape that only settle an IME composition aren't ours.
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') event.currentTarget.value = currentTitle;
          if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
        }}
        className={`block w-full truncate rounded-row bg-transparent px-2 py-0.5 font-bold text-fg-prominent outline-none transition-colors duration-panel ease-panel focus:bg-border-subtle ${
          isReadOnly ? '' : 'hover:bg-border-subtle'
        }`}
        style={{ fontSize: 'var(--font-size-note-title)', lineHeight: 1.2, letterSpacing: '-0.01em', fontFamily: 'var(--font-family-note)' }}
      />
    </div>
  );
}
