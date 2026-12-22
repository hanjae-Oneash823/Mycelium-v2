import { useEffect, useRef, type CSSProperties } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { registerEditorView, unregisterEditorView } from '../../editor/editorRegistry';
import { markdownSetup } from '../../editor/extensions/markdownSetup';

/** Not a path any note can have, so it never collides with an open one. */
const PREVIEW_KEY = 'settings:note-preview';

/** Short, so everything the settings change (gaps, headings, lists, quotes) shows without scrolling. */
const SAMPLE = `The **PARP1 band** is clean, but the *loading control* still drifts.
## Next steps
다음 실험은 새 버퍼로 진행한다. Everything else stays the same.
- Longer transfer, 90 minutes
    - Kept at 4 °C
- New secondary antibody, \`1:5000\`
> The gel is only as good as the buffer you ran it in.`;

/** The real editor on a sample note, so what you see here is exactly what notes look like. */
export function NotePreview({ vaultRoot }: { vaultRoot: string }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hostRef.current) return;
    const view = new EditorView({
      state: EditorState.create({ doc: SAMPLE, extensions: markdownSetup(vaultRoot, () => undefined, true) }),
      parent: hostRef.current,
    });
    registerEditorView(PREVIEW_KEY, view);
    return () => {
      unregisterEditorView(PREVIEW_KEY);
      view.destroy();
    };
  }, [vaultRoot]);

  return (
    <div
      ref={hostRef}
      role="group"
      aria-label="Sample note"
      className="h-[42%] min-h-40 shrink-0 border-b border-border"
      // The editor's room below the last line is for writing; the sample doesn't need it.
      style={{ '--space-scroll-overscroll': 'var(--space-content-md)' } as CSSProperties}
    />
  );
}
