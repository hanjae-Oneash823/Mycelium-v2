import { syntaxTree } from '@codemirror/language';
import { EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { changeSettings, useSettingsStore } from '../../app/settings/settingsStore';
import { matchFenceLanguage } from './codeFence';
import { CODE_LANGUAGES, findCodeLanguage } from './codeLanguages';

const COPIED_MS = 1200;

// Hardcoded glyphs, so `innerHTML` carries no injection risk.
const glyph = (paths: string) =>
  `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
const NUMBERS_ICON = glyph('<path d="M7 4h7M7 8h7M7 12h7M2.2 3.2 3.4 2.5v3.6M2.2 10.3c.3-.9 2-.8 1.9.2 0 .8-1.9 1.5-1.9 2.5h2"/>');
const COPY_ICON = glyph('<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-.5a.5.5 0 0 0-.5-.5H3a.5.5 0 0 0-.5.5v7a.5.5 0 0 0 .5.5h.5"/>');
const COPIED_ICON = glyph('<path d="m3 8.5 3.2 3.2L13 4.8"/>');

/** Language menu, line-number toggle and copy button in a code block's top right corner. Shown on hover (codeToolbarHover). */
export class CodeToolbarWidget extends WidgetType {
  constructor(
    private readonly language: string,
    private readonly readOnly: boolean,
  ) {
    super();
  }

  eq(other: CodeToolbarWidget) {
    return other.language === this.language && other.readOnly === this.readOnly;
  }

  toDOM(view: EditorView) {
    const toolbar = document.createElement('span');
    toolbar.className = 'cm-md-code-toolbar';
    const numbers = iconButton('Toggle line numbers', NUMBERS_ICON, () => {
      changeSettings({ isCodeLineNumbersOn: !useSettingsStore.getState().isCodeLineNumbersOn });
      // Only registered note editors are refreshed by the setting itself.
      view.requestMeasure();
    });
    numbers.classList.add('cm-md-code-numbers-toggle');
    const copy = iconButton('Copy code', COPY_ICON, () => void copyCode(view, toolbar, copy));
    toolbar.append(this.languageMenu(view), numbers, copy);
    return toolbar;
  }

  private languageMenu(view: EditorView): HTMLSelectElement {
    const select = document.createElement('select');
    select.className = 'cm-md-code-language';
    select.disabled = this.readOnly;
    select.setAttribute('aria-label', 'Code language');
    select.add(new Option('Plain text', ''));
    const known = findCodeLanguage(this.language);
    // A language the app can't color keeps its own name instead of reading as plain text.
    if (this.language && !known) select.add(new Option(this.language, this.language));
    for (const { label, aliases } of CODE_LANGUAGES) select.add(new Option(label, aliases[0]));
    select.value = known ? known.aliases[0] : this.language;
    select.addEventListener('change', () => setLanguageAt(view, view.posAtDOM(select), select.value));
    return select;
  }
}

function iconButton(label: string, icon: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.innerHTML = icon;
  // Keeps the caret and focus in the note; the click itself still fires.
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', onClick);
  return button;
}

// Both look the block up when used: a widget is reused as the text above it changes.

function setLanguageAt(view: EditorView, pos: number, name: string) {
  const line = view.state.doc.lineAt(pos);
  const language = matchFenceLanguage(line.text);
  if (!language) return;
  view.dispatch({
    changes: { from: line.from + language.from, to: line.from + language.to, insert: name },
    userEvent: 'input.codeLanguage',
  });
  view.focus();
}

async function copyCode(view: EditorView, toolbar: HTMLElement, button: HTMLButtonElement) {
  let node: SyntaxNode | null = syntaxTree(view.state).resolve(view.posAtDOM(toolbar), -1);
  while (node && node.name !== 'FencedCode') node = node.parent;
  if (!node) return;
  // CodeText leaves out the fences and any quote or list prefix.
  const code = node.getChildren('CodeText').map((part) => view.state.sliceDoc(part.from, part.to)).join('');
  try {
    await navigator.clipboard.writeText(code);
    button.innerHTML = COPIED_ICON;
    button.title = 'Copied';
  } catch (error: unknown) {
    console.error('Failed to copy code', error);
    button.title = "Couldn't copy";
  }
  setTimeout(() => {
    button.innerHTML = COPY_ICON;
    button.title = 'Copy code';
  }, COPIED_MS);
}

/** Shows the toolbar of the block under the pointer. A block's lines are separate siblings, so CSS `:hover` can't. */
export const codeToolbarHover = ViewPlugin.fromClass(
  class {
    private shown: HTMLElement | null = null;

    show(target: EventTarget | null) {
      let line = target instanceof Element ? target.closest('.cm-md-codeblock-line') : null;
      while (line && !line.classList.contains('cm-md-codeblock-line-first')) line = line.previousElementSibling;
      const toolbar = line?.querySelector<HTMLElement>('.cm-md-code-toolbar') ?? null;
      if (toolbar === this.shown) return;
      this.shown?.removeAttribute('data-visible');
      toolbar?.setAttribute('data-visible', '');
      this.shown = toolbar;
    }
  },
  {
    eventHandlers: {
      mouseover(event) { this.show(event.target); },
      mouseleave() { this.show(null); },
    },
  },
);
