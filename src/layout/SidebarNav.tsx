import { CirclesThree, FilePdf, Flask, Heartbeat, Note, Robot } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { PROVIDER_ORDER } from '../agents/newChatPick';
import type { AgentProvider } from '../agents/agentSessions';
import { PresetIcon } from '../terminal/TerminalPresetBar';
import { useStickyStore } from '../sticky/stickyStore';
import { NavRow } from './NavRow';
import { SidebarPacket } from './SidebarPacket';

const HEALTH_PINK = '#ec4899';
const PDF_RED = '#db6657';
/** Sticky board is hidden for now; flip to bring its nav button back. */
const IS_STICKY_BOARD_VISIBLE = false;

interface SidebarNavProps {
  isHealthActive: boolean;
  onToggleHealth: () => void;
  isLabActive: boolean;
  onToggleLab: () => void;
  isStickyMode: boolean;
  onToggleStickyMode: () => void;
  isBubbleMode: boolean;
  onToggleBubbleMode: () => void;
  isPdfsOpen: boolean;
  onTogglePdfs: () => void;
  isAgentActive: boolean;
  onSelectAgent: () => void;
  /** Opens the new-chat view with this agent picked. */
  onNewAgentChat: (provider: AgentProvider) => void;
}

/** Top packet of the left sidebar. Its rows toggle a dock below it, a
 *  full-content-area mode (sticky board). Search and tags now live in the right panel's layers. The
 *  2D/3D graph views are hidden from here for now (still reachable as
 *  content-area modes, just not from this nav — see isGraphMode/
 *  isGraph2DMode in App.tsx), not removed outright. */
export function SidebarNav({
  isHealthActive,
  onToggleHealth,
  isLabActive,
  onToggleLab,
  isStickyMode,
  onToggleStickyMode,
  isBubbleMode,
  onToggleBubbleMode,
  isPdfsOpen,
  onTogglePdfs,
  isAgentActive,
  onSelectAgent,
  onNewAgentChat,
}: SidebarNavProps) {
  const stickyCount = useStickyStore((state) => state.notes.length);

  return (
    <SidebarPacket>
      <div className="relative">
        <NavRow label="Agent" isActive={isAgentActive} onClick={onSelectAgent} accentColor="var(--accent-link)" isStartAligned>
          <Robot size={ICON_SIZE.xl} className="text-accent-link" />
          <span className="ml-2 text-sm font-medium">Agent</span>
        </NavRow>
        {/* Siblings over the bar, not inside it: buttons can't nest. The bar's active tint shows through. */}
        <div className="absolute inset-y-0 right-2 flex items-center gap-1">
          {PROVIDER_ORDER.map((provider) => (
            <button
              key={provider}
              type="button"
              aria-label={`New ${provider} chat`}
              title={`New ${provider} chat`}
              onClick={() => onNewAgentChat(provider)}
              className="flex size-7 items-center justify-center opacity-75 transition-opacity hover:opacity-100"
            >
              <PresetIcon command={provider} size={ICON_SIZE.lg} />
            </button>
          ))}
        </div>
      </div>
      <div className="mt-1.5 grid grid-cols-4 gap-1.5">
        <NavRow label="Bubble Navigator" isActive={isBubbleMode} onClick={onToggleBubbleMode} accentColor="var(--accent-tag)">
          <CirclesThree size={ICON_SIZE.xl} className="text-accent-tag" />
        </NavRow>
        <NavRow label="Imported PDFs" isActive={isPdfsOpen} onClick={onTogglePdfs} accentColor={PDF_RED}>
          <FilePdf size={ICON_SIZE.xl} style={{ color: PDF_RED }} />
        </NavRow>
        <NavRow label="Health & habits (⌘H)" isActive={isHealthActive} onClick={onToggleHealth} accentColor={HEALTH_PINK}>
          <Heartbeat size={ICON_SIZE.xl} style={{ color: HEALTH_PINK }} />
        </NavRow>
        <NavRow label="Lab notebook" isActive={isLabActive} onClick={onToggleLab} accentColor="var(--accent-lab)">
          <Flask size={ICON_SIZE.xl} className="text-accent-lab" />
        </NavRow>
        {IS_STICKY_BOARD_VISIBLE && (
          <NavRow label="Sticky board" isActive={isStickyMode} onClick={onToggleStickyMode} count={stickyCount}>
            <Note size={ICON_SIZE.xl} />
          </NavRow>
        )}
      </div>
    </SidebarPacket>
  );
}
