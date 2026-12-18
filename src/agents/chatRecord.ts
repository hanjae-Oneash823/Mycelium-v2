// Auxin's own record of a Codex or agy chat (Claude keeps a readable
// transcript of its own). One JSON object per line, appended as the chat
// runs and replayed through the same parsers to show it again. User messages
// are recorded as shown, not as sent, which carries the vault excerpts.
// Pure, so `chatRecord.check.ts` runs under plain node; the file itself is
// `chat_record_*` in src-tauri/src/commands/chat_record.rs.
import { addUserMessage, EMPTY_CHAT, type ChatState } from './chatStream.ts';
import { applyCodexItem, type CodexItem } from './codexChat.ts';
import { applyAgyLine, fillAgyToolResult } from './agyChat.ts';

export type RecordLine =
  | { user: { id: string; text: string } }
  | { codex: CodexItem }
  // ponytail: every agy line is kept, text deltas included; keep only DONE steps if records get big.
  | { agy: unknown }
  | { agyOutput: { step: number; output: string } };

export const recordLine = (line: RecordLine): string => JSON.stringify(line);

function applyRecordLine(state: ChatState, raw: unknown): ChatState {
  const line = raw as Partial<Record<string, unknown>> | null;
  if (!line || typeof line !== 'object') return state;
  const user = line.user as { id?: unknown; text?: unknown } | undefined;
  if (user && typeof user.id === 'string' && typeof user.text === 'string') return addUserMessage(state, user.id, user.text);
  const codex = line.codex as CodexItem | undefined;
  if (codex && typeof codex.id === 'string' && typeof codex.type === 'string') return applyCodexItem(state, codex, true);
  if ('agy' in line) return applyAgyLine(state, line.agy);
  const spilled = line.agyOutput as { step?: unknown; output?: unknown } | undefined;
  if (spilled && typeof spilled.step === 'number' && typeof spilled.output === 'string') return fillAgyToolResult(state, spilled.step, spilled.output);
  return state;
}

/** The chat a record describes, settled: a run cut off mid-turn shows what it got, not a working state. */
export function replayRecord(text: string, start: ChatState = EMPTY_CHAT): ChatState {
  const replayed = text.split('\n').reduce<ChatState>((state, line) => {
    if (!line.trim()) return state;
    try {
      return applyRecordLine(state, JSON.parse(line));
    } catch {
      return state; // A line cut short by a crash; the rest still shows.
    }
  }, start);
  return { ...replayed, isWorking: false, streamingText: '' };
}
