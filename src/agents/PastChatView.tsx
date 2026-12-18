import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { ArrowCounterClockwise } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { useSmoothWheelScroll } from '../layout/useSmoothWheelScroll';
import { EMPTY_CHAT, applyLines, groupToolRuns, type ChatState } from './chatStream';
import { ChatRowView } from './ChatView';
import { agentProvider, type AgentSession } from './agentSessions';
import { replayRecord } from './chatRecord';
import { useCitationPreview } from './CitationPreview';
import { MessageIndex, type SentMessage } from './MessageIndex';

interface PastChatViewProps {
  chat: AgentSession;
  vaultRoot?: string;
  onResume: () => void;
  onOpenPath?: (relativePath: string) => void;
}

const TEXT_STYLE = { fontSize: 'var(--font-size-sm)' };
const noop = () => {};

type Transcript = { state: 'loading' } | { state: 'loaded'; chat: ChatState } | { state: 'none'; reason: string };

/** A closed chat, read-only: its saved transcript and a button to continue it. Starts no process. */
export function PastChatView({ chat, vaultRoot, onResume, onOpenPath }: PastChatViewProps) {
  const [transcript, setTranscript] = useState<Transcript>({ state: 'loading' });
  const listRef = useRef<HTMLDivElement>(null);
  useSmoothWheelScroll(listRef, true);

  useEffect(() => {
    let isCancelled = false;
    // Claude's own transcript; Codex and agy chats are Auxin's record (`chatRecord.ts`).
    const read = chat.claudeSessionId
      ? invoke<string | null>('claude_transcript_read', { sessionUuid: chat.claudeSessionId }).then((text) => text && applyLines(EMPTY_CHAT, text))
      : invoke<string | null>('chat_record_read', { id: chat.id }).then((text) => text && replayRecord(text));
    read
      .then((loaded) => {
        if (isCancelled) return;
        const reason = chat.claudeSessionId
          ? 'The saved conversation is gone.'
          : 'No preview for this chat (it ran before Auxin recorded chats). Resume the thread to keep going; it remembers the conversation.';
        setTranscript(loaded ? { state: 'loaded', chat: loaded } : { state: 'none', reason });
      })
      .catch((error: unknown) => {
        if (!isCancelled) setTranscript({ state: 'none', reason: `Couldn't read the conversation: ${String(error)}` });
      });
    return () => {
      isCancelled = true;
    };
  }, [chat.claudeSessionId, chat.id]);

  // Open at the end of the conversation, like an active chat.
  useEffect(() => {
    const list = listRef.current;
    if (transcript.state === 'loaded' && list) list.scrollTop = list.scrollHeight;
  }, [transcript]);

  const rows = useMemo(() => (transcript.state === 'loaded' ? groupToolRuns(transcript.chat.items) : []), [transcript]);
  const sent = useMemo<SentMessage[]>(() => rows.flatMap((row) => (row.kind === 'user' ? [{ id: row.id, text: row.text }] : [])), [rows]);
  const citations = useCitationPreview({ vaultRoot, onOpenPath });
  const openCitation = citations.open;

  let body: ReactNode;
  if (transcript.state === 'loading') body = <p className="text-fg-faint" style={TEXT_STYLE}>Loading…</p>;
  else if (transcript.state === 'none') body = <p className="text-fg-faint" style={TEXT_STYLE}>{transcript.reason}</p>;
  else {
    body = rows.map((row) => (
      <ChatRowView key={row.id} row={row} onDecide={noop} onAnswer={noop} onSwitchModel={noop} onOpenWikilink={openCitation} />
    ));
  }

  return (
    <div ref={citations.areaRef} data-agent-provider={agentProvider(chat.baseCommand)} className="agent-chat flex min-h-0 flex-1 flex-col gap-3">
      {citations.overlay}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={listRef}
          {...citations.hoverProps}
          className={`chat-messages sidebar-scroll flex min-h-0 flex-1 select-text flex-col overflow-y-auto px-1.5 pt-12 pb-1 ${sent.length > 1 ? 'pl-12' : ''}`}
        >
          <div className="agent-content-column flex flex-col gap-2">{body}</div>
        </div>
        <MessageIndex listRef={listRef} messages={sent} />
      </div>
      <div className="agent-content-column shrink-0">
        <button
          type="button"
          onClick={onResume}
          className="flex w-full items-center justify-center gap-1.5 rounded-chat border-2 border-border-subtle bg-bg px-2.5 py-2 text-fg-muted transition-colors duration-panel ease-panel hover:border-border-strong hover:text-fg-prominent"
          style={TEXT_STYLE}
        >
          <ArrowCounterClockwise size={ICON_SIZE.sm} />
          Resume this thread
        </button>
      </div>
    </div>
  );
}
