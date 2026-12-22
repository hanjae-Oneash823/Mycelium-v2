import type { MouseEvent as ReactMouseEvent } from 'react';
import { X } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { TAB_ICONS, type TabItem } from './TabBar';
import { trackGlow } from './trackGlow';
import { JOIN_TARGET_CLASS } from './TabDragGhost';

/** `data-parent-path` of split segments — keeps them out of TabBar's
 *  folder-scoped reorder, which only ever matches the dragged tab's group. */
export const SPLIT_PARENT_PATH = '__split__';

interface SplitTabRowProps {
  /** The split's tabs in pane order. */
  tabs: TabItem[];
  activeTabId: string;
  draggedId: string | null;
  /** The dragged tab would join this split if released now. */
  isJoinTarget: boolean;
  /** One of this row's tabs is being dragged off it — its segment folds away
   *  to preview the split without it. */
  isSeparating: boolean;
  onMouseDown: (tabId: string, event: ReactMouseEvent<HTMLDivElement>) => void;
  onMouseEnter: (tabId: string, event: ReactMouseEvent<HTMLDivElement>) => void;
  onMouseLeave: () => void;
  onClick: (tabId: string) => void;
  onContextMenu: (tab: TabItem, event: ReactMouseEvent<HTMLDivElement>) => void;
  onClose: (tabId: string, segment: HTMLElement | null) => void;
}

/** One sidebar card for a split view (Arc-style): its tabs side by side,
 *  the focused pane's segment emphasised. Each segment is still its own
 *  `data-tab-id` element, so hover previews, dragging and closing work per tab. */
export function SplitTabRow({
  tabs,
  activeTabId,
  draggedId,
  isJoinTarget,
  isSeparating,
  onMouseDown,
  onMouseEnter,
  onMouseLeave,
  onClick,
  onContextMenu,
  onClose,
}: SplitTabRowProps) {
  const isActive = tabs.some((tab) => tab.id === activeTabId);
  return (
    <div
      data-split-row=""
      onMouseMove={isActive ? trackGlow : undefined}
      className={`tab-card flex shrink-0 select-none rounded-[5px] border transition-colors duration-panel ease-panel ${
        isActive
          ? 'tab-glow border-[color:var(--tree-line-active,var(--border-strong))] bg-[color:var(--color-tab-active-bg)] text-fg shadow-[var(--shadow-float)]'
          : 'border-transparent bg-[color:var(--color-tab-bg)] text-fg'
      } ${isJoinTarget ? JOIN_TARGET_CLASS : ''} ${isSeparating ? 'outline-dashed outline-1 outline-offset-2 outline-[color:var(--fg-faint)]' : ''}`}
    >
      {tabs.map((tab, index) => {
        const TabIcon = TAB_ICONS[tab.kind];
        const isFocused = isActive && tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            data-tab-id={tab.id}
            data-parent-path={SPLIT_PARENT_PATH}
            onMouseDown={(event) => onMouseDown(tab.id, event)}
            onMouseEnter={(event) => onMouseEnter(tab.id, event)}
            onMouseLeave={onMouseLeave}
            onClick={() => onClick(tab.id)}
            onContextMenu={(event) => onContextMenu(tab, event)}
            title={tab.label}
            className={`group flex min-w-0 basis-0 cursor-pointer items-center gap-1 overflow-hidden py-1 transition-[flex-grow,padding,opacity] duration-panel ease-panel ${
              index > 0 ? 'border-l border-[color:var(--border-subtle)]' : ''
            } ${
              draggedId === tab.id ? (isSeparating ? 'grow-0 px-0 opacity-0' : 'grow px-1.5 opacity-40') : 'grow px-1.5'
            } ${
              isFocused ? 'font-medium text-fg-prominent' : 'text-fg-muted hover:text-fg-prominent'
            }`}
          >
            <TabIcon size={ICON_SIZE.sm} className={`shrink-0 ${tab.kind === 'pdf' ? 'text-accent-link-broken' : ''}`} />
            <span className="min-w-0 flex-1 truncate" style={{ fontSize: 'var(--font-size-sm)' }}>
              {tab.label}
            </span>
            {tab.closable && (
              <button
                type="button"
                aria-label={`Close ${tab.label}`}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose(tab.id, event.currentTarget.closest<HTMLElement>('[data-tab-id]'));
                }}
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-row text-fg-faint opacity-0 transition-opacity hover:bg-border-default hover:text-fg-prominent group-hover:opacity-100"
              >
                <X size={ICON_SIZE.xs} weight="bold" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
