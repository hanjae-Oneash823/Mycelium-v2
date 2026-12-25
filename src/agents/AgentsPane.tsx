import { type CSSProperties, lazy, memo, type MouseEvent, type ReactNode, type Ref, Suspense, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ChatCircle, GearSix, SidebarSimple, TerminalWindow, X } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { BrandGlyph } from '../layout/BrandGlyph';
import { liveWidth } from '../layout/liveResize';
import { ResizeHandle } from '../layout/ResizeHandle';
import { SIDEBAR_TOGGLE_EASING, SIDEBAR_TOGGLE_MS } from '../layout/panelLayoutStore';
import { workspaceLogoHover } from '../layout/workspaces';
import { useSmoothWheelScroll } from '../layout/useSmoothWheelScroll';
import { SidebarPacket } from '../layout/SidebarPacket';
import { useStableEvent } from '../ui/useStableEvent';
import { useHoverTooltip } from '../ui/HoverTooltip';
import { ContextMenu } from '../ui/ContextMenu';
import { CloseAllTabsButton } from '../layout/CloseAllTabsButton';
import { TerminalPanel } from '../terminal/TerminalPanel';
import { useTerminalAppearance } from '../terminal/terminalAppearance';
import { useSettingsView } from '../app/settings/settingsViewStore';
import { PresetIcon } from '../terminal/TerminalPresetBar';
import { ChatView } from './ChatView';
import { NewChatHome } from './NewChatHome';
import { PastChatView } from './PastChatView';
import { closedLabel, type PastChat } from './pastChats';
import { agentProvider, conversationIdOf, processIdOf, useAgentSessions, type AgentMode, type AgentSession, type AgentStatus } from './agentSessions';

interface AgentsPaneProps {
  vaultRoot?: string;
  isMain?: boolean;
  /** The current workspace's color (null = none), for the start screen's logo. */
  workspaceColor?: string | null;
  /** Opens a vault file from a chat (sources, citations). */
  onOpenPath?: (relativePath: string) => void;
}

interface SessionRowProps {
  session: AgentSession;
  isActive: boolean;
  onSelect: () => void;
  onClose: () => void;
  onContextMenu: (event: MouseEvent) => void;
}

/** Labels are `preset · topic`; the topic is what tells sessions apart. */
function topicOf(label: string): string {
  const separator = label.indexOf(' · ');
  return separator === -1 ? label : label.slice(separator + 3);
}

/** The row's leading mark: live state when there is one, else the preset's icon. */
function StatusMark({ session, status }: { session: AgentSession; status: AgentStatus }) {
  if (status === 'working' && !session.hasExited) {
    return (
      <span className="working-dots flex items-end gap-[3px]" aria-label="working">
        <span />
        <span />
        <span />
      </span>
    );
  }
  if (status === 'waiting') return <span className="size-2 animate-pulse rounded-full bg-[var(--agent-accent,var(--accent-link))]" aria-label="needs you" />;
  if (status === 'unread') return <span className="size-1.5 rounded-full bg-[var(--agent-accent,var(--fg-prominent))]" aria-label="new reply" />;
  return (
    <span className={session.hasExited ? 'opacity-40' : ''}>
      <PresetIcon command={session.baseCommand} />
    </span>
  );
}

interface ArmedXButtonProps {
  label: string;
  /** Classes for the idle X (hover reveal); dropped while armed so the red X stays visible. */
  idleClassName: string;
  onConfirm: () => void;
}

/** Two-click X: the first click arms it (red, "really?"), the second acts. Leaving or blurring disarms. */
function ArmedXButton({ label, idleClassName, onConfirm }: ArmedXButtonProps) {
  const [isArmed, setIsArmed] = useState(false);
  return (
    <button
      type="button"
      aria-label={isArmed ? `Really ${label.toLowerCase()}?` : label}
      title={label}
      onClick={() => (isArmed ? onConfirm() : setIsArmed(true))}
      onMouseLeave={() => setIsArmed(false)}
      onBlur={() => setIsArmed(false)}
      className={`flex shrink-0 items-center gap-1 ${isArmed ? 'text-accent-danger' : idleClassName}`}
    >
      {isArmed && <span style={{ fontSize: 'var(--font-size-xs)' }}>really?</span>}
      <X size={ICON_SIZE.sm} />
    </button>
  );
}

function SessionRow({ session, isActive, onSelect, onClose, onContextMenu }: SessionRowProps) {
  const status = useAgentSessions((state) => state.statuses[session.id] ?? 'idle');
  const isUnread = status === 'unread';
  return (
    <div
      data-agent-provider={agentProvider(session.baseCommand)}
      onContextMenu={onContextMenu}
      className={`group/session flex items-center gap-2 rounded-row px-1.5 py-1 transition-colors duration-panel ease-panel ${
        isActive ? 'bg-bg-packet-active text-fg-prominent' : 'text-fg-muted hover:bg-[color-mix(in_srgb,var(--color-packet-active-bg)_50%,transparent)] hover:text-fg-prominent'
      }`}
      style={{ fontSize: 'var(--font-size-sm)' }}
    >
      <button
        type="button"
        onClick={onSelect}
        title={`${session.label}\n${session.baseCommand}${session.hasExited ? '\n(exited)' : ''}`}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="flex w-[18px] shrink-0 items-center justify-center">
          <StatusMark session={session} status={status} />
        </span>
        <span className={`truncate ${session.hasExited ? 'text-fg-faint' : ''} ${isUnread ? 'font-semibold text-fg-prominent' : ''}`}>
          {topicOf(session.label)}
        </span>
      </button>
      <ArmedXButton
        label={session.hasExited ? 'Close session' : 'End session'}
        idleClassName="text-fg-faint opacity-0 transition-opacity hover:text-fg-prominent group-hover/session:opacity-100"
        onConfirm={onClose}
      />
    </div>
  );
}

interface ListSectionProps {
  label: string;
  count: number;
  emptyText: string;
  /** Set to make the section fill the rest of the list and scroll its rows under a pinned heading. */
  scrollRef?: Ref<HTMLDivElement>;
  className?: string;
  /** Shown at the heading's right end. */
  action?: ReactNode;
  children: ReactNode;
}

/** A headed group in the chat list; stays visible when empty. */
function ListSection({ label, count, emptyText, scrollRef, className = '', action, children }: ListSectionProps) {
  const smallStyle = { fontSize: 'var(--font-size-xs)' };
  const body = count > 0 ? children : <p className="px-1.5 text-fg-faint opacity-60" style={smallStyle}>{emptyText}</p>;
  return (
    <section aria-label={`${label} chats`} className={`flex flex-col gap-0.5 ${scrollRef ? 'min-h-0 flex-1' : 'shrink-0'} ${className}`}>
      <div className="flex shrink-0 items-center justify-between">
        <h3 className="px-1.5 py-0.5 font-mono font-semibold text-fg-muted" style={smallStyle}>
          {label}{count > 0 && ` · ${count}`}
        </h3>
        {action}
      </div>
      {scrollRef ? (
        <div ref={scrollRef} className="sidebar-scroll thin-scrollbar flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">{body}</div>
      ) : body}
    </section>
  );
}

interface HoverListProps {
  label: string;
  count: number;
  /** Header row inside the popover (e.g. a clear-all action). */
  action?: ReactNode;
  children: ReactNode;
}

/** A compact button whose list drops down on hover or keyboard focus. Positioned against the
 *  nearest `relative` ancestor, so the list spans the whole button row, not just this button. */
function HoverList({ label, count, action, children }: HoverListProps) {
  return (
    <div className="group/hover-list flex min-w-0 flex-1">
      <button
        type="button"
        aria-haspopup="true"
        className="flex min-w-0 flex-1 items-center justify-center rounded-row px-2 py-1 font-mono text-fg-muted transition-colors duration-panel ease-panel group-hover/hover-list:bg-[color-mix(in_srgb,var(--color-packet-active-bg)_50%,transparent)] group-hover/hover-list:text-fg-prominent"
        style={{ fontSize: 'var(--font-size-xs)' }}
      >
        {label}{count > 0 && ` · ${count}`}
      </button>
      {/* pt-1 bridges the gap so the pointer can travel from button to list without closing it. */}
      <div className="absolute inset-x-0 top-full z-30 hidden pt-1 group-focus-within/hover-list:block group-hover/hover-list:block">
        <div className="sidebar-scroll thin-scrollbar flex max-h-[60vh] flex-col gap-0.5 overflow-y-auto border border-border bg-bg p-1 shadow-[var(--shadow-float)]">
          {action && <div className="flex justify-end">{action}</div>}
          {children}
        </div>
      </div>
    </div>
  );
}

interface PastRowProps {
  chat: PastChat<AgentSession>;
  isActive: boolean;
  onView: () => void;
  onForget: () => void;
  onContextMenu: (event: MouseEvent) => void;
}

/** A closed chat: opening it shows the transcript; nothing runs until "Resume this thread". */
function PastRow({ chat, isActive, onView, onForget, onContextMenu }: PastRowProps) {
  return (
    <div
      data-agent-provider={agentProvider(chat.baseCommand)}
      onContextMenu={onContextMenu}
      className={`group/session flex items-center gap-2 rounded-row px-1.5 py-1 transition-colors duration-panel ease-panel ${
        isActive ? 'bg-bg-packet-active text-fg-prominent' : 'text-fg-faint hover:bg-[color-mix(in_srgb,var(--color-packet-active-bg)_50%,transparent)] hover:text-fg-prominent'
      }`}
      style={{ fontSize: 'var(--font-size-sm)' }}
    >
      <button type="button" onClick={onView} title={chat.label} className="flex min-w-0 flex-1 items-center gap-2 text-left">
        <span className="flex w-[18px] shrink-0 items-center justify-center opacity-40">
          <PresetIcon command={chat.baseCommand} />
        </span>
        <span className="truncate">{topicOf(chat.label)}</span>
        <span className="ml-auto shrink-0 font-mono text-fg-faint group-hover/session:hidden" style={{ fontSize: 'var(--font-size-xs)' }}>
          {closedLabel(chat.closedAt)}
        </span>
      </button>
      <ArmedXButton
        label="Delete chat"
        idleClassName="hidden text-fg-faint hover:text-fg-prominent group-hover/session:flex"
        onConfirm={onForget}
      />
    </div>
  );
}

/** The rail's corner controls: a bare icon, brightening on hover — no square behind it. */
function RailIconButton({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  const { hoverProps, hide, tooltip } = useHoverTooltip(title);
  return (
    <>
      <button
        type="button"
        aria-label={title}
        onClick={() => {
          hide();
          onClick();
        }}
        {...hoverProps}
        className="flex text-fg-prominent transition-colors duration-panel ease-panel hover:text-fg-full"
      >
        {children}
      </button>
      {tooltip}
    </>
  );
}

const RAIL_WIDTH_KEY = 'auxin.agentRailWidth';
const RAIL_WIDTH_VAR = '--width-agent-rail';
const RAIL_OPEN_KEY = 'auxin.agentRailOpen';

// Restore the dragged rail width once at load; the CSS var is the live value.
const savedRailWidth = Number(localStorage.getItem(RAIL_WIDTH_KEY));
if (savedRailWidth > 0) document.documentElement.style.setProperty(RAIL_WIDTH_VAR, `${savedRailWidth}px`);

const MODES: ReadonlyArray<{ mode: AgentMode; Icon: typeof ChatCircle }> = [
  { mode: 'chat', Icon: ChatCircle },
  { mode: 'terminal', Icon: TerminalWindow },
];

/** Chat ↔ terminal for an agent session — restarts the same conversation in the other view. */
function ModeToggle({ mode, onChange }: { mode: AgentMode; onChange: (mode: AgentMode) => void }) {
  return (
    <div className="flex border border-border">
      {MODES.map(({ mode: option, Icon }) => (
        <button
          key={option}
          type="button"
          title={`Show as ${option}`}
          aria-pressed={option === mode}
          onClick={() => onChange(option)}
          className={`flex h-5 w-6 items-center justify-center transition-colors duration-panel ease-panel ${
            option === mode ? 'bg-border-subtle text-fg-prominent' : 'text-fg-faint hover:text-fg-prominent'
          }`}
        >
          <Icon size={ICON_SIZE.sm} weight={option === mode ? 'fill' : 'regular'} />
        </button>
      ))}
    </div>
  );
}

interface SessionViewProps {
  session: AgentSession;
  isShown: boolean;
  vaultRoot?: string;
  fontSize: number;
  themeId: string;
  onOpenPath?: (relativePath: string) => void;
}

/** One session's chat or terminal, hidden rather than unmounted while another is showing. */
const SessionView = memo(function SessionView({ session, isShown, vaultRoot, fontSize, themeId, onOpenPath }: SessionViewProps) {
  const onExit = useStableEvent(() => useAgentSessions.getState().markExited(session.id));
  return (
    <div className={isShown ? `flex min-h-0 flex-1 flex-col ${session.mode === 'terminal' ? 'agent-content-column' : ''}` : 'hidden'}>
      {session.mode === 'chat' ? (
        <ChatView session={session} vaultRoot={vaultRoot} onExit={onExit} onOpenPath={onOpenPath} />
      ) : (
        <TerminalPanel
          sessionId={processIdOf(session)}
          command={session.runCommand}
          vaultRoot={vaultRoot}
          fontSize={fontSize}
          themeId={themeId}
          onExit={onExit}
        />
      )}
    </div>
  );
});

/** The Agents right-panel layer: a list of agent sessions, each its own pty,
 *  and the selected one's terminal below. Every session's terminal stays
 *  mounted (hidden) so scrollback survives switching — see `TerminalPanel`. */
// three.js loads with the map, not with the app.
const VaultMapBox = lazy(() => import('../rag/VaultMapBox').then((m) => ({ default: m.VaultMapBox })));

export const AgentsPane = memo(function AgentsPane({ vaultRoot, onOpenPath, isMain = false, workspaceColor = null }: AgentsPaneProps) {
  const { sessions, activeId, pastChats, viewedPastId, pinnedIds } = useAgentSessions(
    useShallow((state) => ({
      sessions: state.sessions,
      activeId: state.activeId,
      pastChats: state.pastChats,
      viewedPastId: state.viewedPastId,
      pinnedIds: state.pinnedIds,
    })),
  );
  // Actions never change; statuses are read by each row, so a chat starting or finishing leaves the pane alone.
  const { start, select, showNewChat, switchMode, close, viewPast, resumePast, forgetPast, clearPast, togglePin } = useAgentSessions.getState();
  const viewedPast = pastChats.find((chat) => chat.id === viewedPastId) ?? null;
  const activeSession = viewedPast ? null : (sessions.find((session) => session.id === activeId) ?? null);
  const listRef = useRef<HTMLDivElement>(null);
  const [logoSpins, setLogoSpins] = useState(0);
  const [rowMenu, setRowMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const openRowMenu = (id: string) => (event: MouseEvent) => {
    event.preventDefault();
    setRowMenu({ id, x: event.clientX, y: event.clientY });
  };
  const isPinned = (id: string) => pinnedIds.includes(id);
  const [isRailOpen, setIsRailOpen] = useState(() => localStorage.getItem(RAIL_OPEN_KEY) !== 'false');
  const setRailOpen = (isOpen: boolean) => {
    setIsRailOpen(isOpen);
    localStorage.setItem(RAIL_OPEN_KEY, String(isOpen));
  };
  useSmoothWheelScroll(listRef);
  const { fontSize, themeId } = useTerminalAppearance();

  const emptyNote = (
    <NewChatHome vaultRoot={vaultRoot} onStart={(command, label, text) => start(command, label, text, !isMain)} />
  );
  const renderPastRow = (chat: PastChat<AgentSession>) => (
    <PastRow
      key={chat.id}
      chat={chat}
      isActive={chat.id === viewedPastId}
      onView={() => viewPast(chat.id)}
      onForget={() => forgetPast(chat.id)}
      onContextMenu={openRowMenu(chat.id)}
    />
  );
  const pastView = viewedPast && (
    // Keyed by id: switching between past chats loads the other transcript.
    <PastChatView key={viewedPast.id} chat={viewedPast} vaultRoot={vaultRoot} onResume={() => resumePast(viewedPast.id)} onOpenPath={onOpenPath} />
  );
  const renderSessionRow = (session: AgentSession) => (
    <SessionRow
      key={session.id}
      session={session}
      isActive={!viewedPast && session.id === activeId}
      onSelect={() => select(session.id)}
      onClose={() => close(session.id)}
      onContextMenu={openRowMenu(session.id)}
    />
  );
  // Pinned chats leave active/past and sit in their own section, in pin order; a pin follows a chat through close and resume.
  const pinnedRows = pinnedIds.flatMap((id) => {
    const session = sessions.find((candidate) => candidate.id === id);
    if (session) return [renderSessionRow(session)];
    const chat = pastChats.find((candidate) => candidate.id === id);
    return chat ? [renderPastRow(chat)] : [];
  });
  const sessionRows = sessions.filter((session) => !isPinned(session.id)).map(renderSessionRow);
  const pastRows = pastChats.filter((chat) => !isPinned(chat.id)).map(renderPastRow);
  // Always shown, both headed, so past chats are one click away.
  const isNewChatShown = !activeSession && !viewedPast;
  const paneActions = (
    <div className="flex items-center gap-2">
      {activeSession && conversationIdOf(activeSession) && (
        <ModeToggle mode={activeSession.mode} onChange={(mode) => void switchMode(activeSession.id, mode)} />
      )}
    </div>
  );
  const clearPastButton = <CloseAllTabsButton label="delete past chats" isDisabled={pastRows.length === 0} onConfirm={clearPast} />;
  const emptyListNote = (text: string) => (
    <p className="px-1.5 py-1 text-fg-faint opacity-60" style={{ fontSize: 'var(--font-size-xs)' }}>{text}</p>
  );
  const chatList = (
    <>
      <div className="mb-1 flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => showNewChat()}
          aria-current={isNewChatShown ? 'page' : undefined}
          // fg-full mixes stay a light wash in both themes.
          className={`flex min-w-0 flex-1 items-center justify-center rounded-[var(--radius-chat)] px-2 py-1.5 font-mono text-fg-prominent transition-colors duration-panel ease-panel hover:bg-[color-mix(in_srgb,var(--new-chat-hover)_45%,transparent)] ${
            isNewChatShown ? 'bg-[color-mix(in_srgb,var(--fg-full)_20%,transparent)] [[data-theme=light]_&]:bg-[color-mix(in_srgb,var(--fg-full)_8%,transparent)] [[data-theme=light]_&]:shadow-[inset_0_0_0_1px_var(--border-default)]' : 'bg-[color-mix(in_srgb,var(--fg-full)_14%,transparent)] [[data-theme=light]_&]:bg-bg-packet-active [[data-theme=light]_&]:hover:bg-[color-mix(in_srgb,var(--new-chat-hover)_20%,transparent)] [[data-theme=light]_&]:shadow-[inset_0_0_0_1px_var(--border-default)]'
          }`}
          style={{ fontSize: 'var(--font-size-sm)', '--new-chat-hover': workspaceColor ?? 'var(--fg-full)' } as CSSProperties}
        >
          + new chat
        </button>
        {/* Full view has no header, so its controls ride beside "new chat". */}
        {isMain && paneActions}
      </div>
      {isMain ? (
        <>
          {/* New chat, running agents and the past heading stay pinned; only past rows scroll. */}
          <ListSection label="active" count={sessionRows.length} emptyText="none running">{sessionRows}</ListSection>
          <ListSection label="pinned" count={pinnedRows.length} emptyText="right-click a chat to pin" className="mt-2">{pinnedRows}</ListSection>
          <ListSection
            label="past"
            count={pastRows.length}
            action={clearPastButton}
            emptyText="closed chats show here"
            scrollRef={listRef}
            className="mt-2"
          >
            {pastRows}
          </ListSection>
        </>
      ) : (
        // The narrow sidebar: lists collapse into two hover buttons so the chat keeps the room.
        <div className="relative flex shrink-0 gap-1">
          <HoverList label="active" count={sessionRows.length + pinnedRows.length}>
            {pinnedRows.length > 0 && (
              <ListSection label="pinned" count={pinnedRows.length} emptyText="" className="mb-1">{pinnedRows}</ListSection>
            )}
            {sessionRows.length > 0 ? sessionRows : emptyListNote('none running')}
          </HoverList>
          <HoverList label="past" count={pastRows.length} action={pastRows.length > 0 ? clearPastButton : undefined}>
            {pastRows.length > 0 ? pastRows : emptyListNote('closed chats show here')}
          </HoverList>
        </div>
      )}
    </>
  );
  const sessionViews = sessions.map((session) => (
    // Keyed by run: a mode switch mounts a fresh view (and process) for the new run.
    <SessionView
      key={processIdOf(session)}
      session={session}
      isShown={!viewedPast && session.id === activeId}
      vaultRoot={vaultRoot}
      fontSize={fontSize}
      themeId={themeId}
      onOpenPath={onOpenPath}
    />
  ));

  return (
    <SidebarPacket
      title={isMain ? undefined : 'Agents'}
      isFill
      isTransparent={isMain}
      className={isMain ? 'main-agent-pane' : undefined}
      actions={isMain ? undefined : paneActions}
    >
      {/* One tree for both layouts (the wrappers collapse with `contents` in the sidebar): a different
          tree would remount every ChatView when the pane moves, restarting its process and resending its prompt. */}
      <div className={isMain ? 'flex min-h-0 flex-1 overflow-hidden' : 'contents'}>
        {/* Full view: sessions in a rail on the left, the chat at reading width beside it. */}
        {/* Hidden by sliding off the left edge (negative margin), so its width — and a drag-resize — never animates. */}
        <div
          inert={isMain && !isRailOpen}
          data-live-width={RAIL_WIDTH_VAR}
          className={isMain ? 'relative flex shrink-0 flex-col border-r border-border-subtle' : 'contents'}
          style={isMain ? {
            width: liveWidth(RAIL_WIDTH_VAR),
            marginLeft: isRailOpen ? 0 : `calc(-1 * var(${RAIL_WIDTH_VAR}))`,
            transition: `margin-left ${SIDEBAR_TOGGLE_MS}ms ${SIDEBAR_TOGGLE_EASING}`,
          } : undefined}
        >
          {isMain && (
            <div className="relative flex shrink-0 justify-center">
              <div className="absolute left-3 top-3">
                <RailIconButton title="Agent settings" onClick={() => useSettingsView.getState().open('agents')}>
                  <GearSix size={ICON_SIZE.lg} />
                </RailIconButton>
              </div>
              <div className="absolute right-3 top-3">
                <RailIconButton title="Hide chat list" onClick={() => setRailOpen(false)}>
                  <SidebarSimple size={ICON_SIZE.lg} />
                </RailIconButton>
              </div>
              <button type="button" aria-label="Spin the logo" onClick={() => setLogoSpins((count) => count + 1)} className="group flex flex-col items-center gap-1 pb-3 pt-4">
                <BrandGlyph hoverColor={workspaceLogoHover(workspaceColor)} spinKey={logoSpins} className="block h-[39px] w-[52px]" />
                <span className="font-mono text-fg-prominent" style={{ fontSize: 'var(--font-size-sm)' }}>agents</span>
              </button>
            </div>
          )}
          <nav
            aria-label="Agent sessions"
            className={isMain
              ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-0.5 px-2 py-1'
              : 'mb-2 flex max-h-48 shrink-0 flex-col gap-0.5 border-b border-border-subtle pb-2'}
          >
            {chatList}
          </nav>
          {isMain && <Suspense fallback={null}><VaultMapBox vaultRoot={vaultRoot ?? null} /></Suspense>}
          {isMain && <ResizeHandle side="left" cssVar={RAIL_WIDTH_VAR} onResizeEnd={(width) => localStorage.setItem(RAIL_WIDTH_KEY, String(width))} />}
        </div>
        <div className={isMain ? 'relative flex min-h-0 min-w-0 flex-1 flex-col' : 'contents'}>
          {isMain && !isRailOpen && (
            <div className="absolute left-3 top-3 z-10">
              <RailIconButton title="Show chat list" onClick={() => setRailOpen(true)}>
                <SidebarSimple size={ICON_SIZE.lg} />
              </RailIconButton>
            </div>
          )}
          {isNewChatShown && emptyNote}
          {sessionViews}
          {pastView}
        </div>
      </div>
      {rowMenu && (
        <ContextMenu
          x={rowMenu.x}
          y={rowMenu.y}
          items={[{ label: isPinned(rowMenu.id) ? 'Unpin' : 'Pin', onSelect: () => togglePin(rowMenu.id) }]}
          onClose={() => setRowMenu(null)}
        />
      )}
    </SidebarPacket>
  );
});
