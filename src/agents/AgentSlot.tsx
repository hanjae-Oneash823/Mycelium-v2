import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { openRelativePath } from '../app/navigation';
import { useViewStore } from '../app/viewStore';
import { useCurrentWorkspace, useWorkspaceColor } from '../layout/workspaceStore';
import { AGENT_TAB_ID } from '../layout/workspaces';
import { AgentsPane } from './AgentsPane';

/** The one element AgentsPane is ever rendered into. It moves between the slots below, so changing the pane's
 *  location never remounts it — which would restart every chat's process. */
const agentHost = document.createElement('div');
agentHost.className = 'contents';

/** Whether the agents pane fills the main view: the Agent tab is focused and no full-area view covers it. */
export function useIsMainAgentShown(): boolean {
  const isAgentTab = useCurrentWorkspace((workspace) => workspace.active === AGENT_TAB_ID);
  return useViewStore((state) => isAgentTab && state.view === null);
}

interface AgentSlotProps {
  /** Takes the pane. Exactly one slot is active at a time. */
  isActive: boolean;
  className: string;
  style?: CSSProperties;
}

/** A place the agents pane can sit. */
export function AgentSlot({ isActive, className, style }: AgentSlotProps) {
  const slotRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!isActive || !slot) return;
    slot.appendChild(agentHost);
    return () => {
      // Unless the other slot already has it.
      if (agentHost.parentElement === slot) agentHost.remove();
    };
  }, [isActive]);
  return <div ref={slotRef} className={className} style={style} />;
}

/** Renders the agents pane into its host. Mounted once, for as long as the vault is open. */
export function AgentsHost({ vaultRoot }: { vaultRoot: string }) {
  const isMain = useIsMainAgentShown();
  const workspaceColor = useWorkspaceColor();
  return createPortal(<AgentsPane vaultRoot={vaultRoot} onOpenPath={openRelativePath} isMain={isMain} workspaceColor={workspaceColor} />, agentHost);
}
