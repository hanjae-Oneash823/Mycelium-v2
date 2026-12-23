import { StateEffect, type EditorState, type Extension } from '@codemirror/state';

// The last few notes that were switched away from, as they were left: text, undo history, cursor and scroll.
// Editor.tsx unmounts on every tab switch, stores its session here, and picks it up again when the note reopens.

export interface OpenTab {
  name: string;
  state: EditorState;
  /** Document position of the line that was at the top of the viewport when the tab was left. */
  scrollPos: number;
}

/** What is on disk after the closing editor's last save. */
export interface DiskState {
  /** Null when the file is gone (renamed or deleted), or was never read. */
  text: string | null;
  /** The last save failed, so the session holds edits that are nowhere else. */
  isUnsaved: boolean;
}

export interface NoteSession {
  tabs: OpenTab[];
  activeTab: number;
  /** The active tab's exact scroll position, for EditorView's `scrollTo`. */
  scroll: StateEffect<unknown> | null;
  /** Settles once the closing editor has finished saving. */
  disk: Promise<DiskState>;
}

export const MAX_SESSIONS = 20;
/** By absolute path, least recently left first. */
const sessions = new Map<string, NoteSession>();

export function storeNoteSession(path: string, session: NoteSession): void {
  sessions.delete(path);
  sessions.set(path, session);
  if (sessions.size > MAX_SESSIONS) sessions.delete([...sessions.keys()][0]);
  // The file vanished before its last save: see forgetNoteSession.
  void session.disk.then(({ text, isUnsaved }) => {
    if (text === null && !isUnsaved && sessions.get(path) === session) sessions.delete(path);
  });
}

/** Hands the session over: while its note is open, the live editor owns it. */
export function takeNoteSession(path: string): NoteSession | null {
  const session = sessions.get(path) ?? null;
  sessions.delete(path);
  return session;
}

/** For a file that was renamed or deleted, so its text and undo history can't turn up in a new note that takes its name. */
export function forgetNoteSession(path: string): void {
  sessions.delete(path);
}

/** The same text, undo history and cursor with new extensions: the old ones call back into the editor that closed. */
export function withExtensions(state: EditorState, extensions: Extension): EditorState {
  return state.update({ effects: StateEffect.reconfigure.of(extensions) }).state;
}

/** The one edit that turns `before` into `after`, leaving their shared start and end alone so the cursor and scroll stay put. */
export function smallestChange(before: string, after: string): { from: number; to: number; insert: string } {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < shorter - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1;
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) };
}
