import { type EditorView, WidgetType } from '@codemirror/view';
import { matchTaskMarker } from './listEditing';

/** The `[ ]`/`[x]` of a task item, drawn as a real checkbox that writes its state back to the note. */
export class TaskCheckboxWidget extends WidgetType {
  constructor(
    private readonly isChecked: boolean,
    private readonly readOnly: boolean,
  ) {
    super();
  }

  eq(other: TaskCheckboxWidget) {
    return other.isChecked === this.isChecked && other.readOnly === this.readOnly;
  }

  toDOM(view: EditorView) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-md-task-checkbox';
    box.checked = this.isChecked;
    box.disabled = this.readOnly;
    box.setAttribute('aria-label', 'Task done');
    // Keeps the caret and focus in the note; the click itself still fires.
    box.addEventListener('mousedown', (event) => event.preventDefault());
    box.addEventListener('change', () => toggleTaskAt(view, view.posAtDOM(box)));
    return box;
  }
}

function toggleTaskAt(view: EditorView, pos: number) {
  // Position is looked up at click time: the widget is reused as text above it changes.
  const line = view.state.doc.lineAt(pos);
  const task = matchTaskMarker(line.text);
  if (!task) return;
  const from = line.from + task.from + 1;
  view.dispatch({ changes: { from, to: from + 1, insert: task.isChecked ? ' ' : 'x' }, userEvent: 'input.toggleTask' });
}
