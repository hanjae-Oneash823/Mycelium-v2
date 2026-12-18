import type { Ref } from 'react';
import { ArrowSquareOut, SquareSplitHorizontal } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { TAB_ICONS, type TabItem } from './TabBar';

/** What releasing a dragged tab would do, beyond a plain reorder. */
export type TabDragIntent = 'combine' | 'add' | 'separate';

const INTENT_LABELS: Record<TabDragIntent, string> = {
  combine: 'Split view',
  add: 'Add to split',
  separate: 'Separate',
};

interface TabDragGhostProps {
  tab: TabItem;
  intent: TabDragIntent | null;
  /** Positioned imperatively by the drag (no re-render per pointer move). */
  ghostRef: Ref<HTMLDivElement>;
}

/** The card that follows the pointer while a tab is dragged in the sidebar,
 *  with a badge naming the split action a release would take. */
export function TabDragGhost({ tab, intent, ghostRef }: TabDragGhostProps) {
  const TabIcon = TAB_ICONS[tab.kind];
  const IntentIcon = intent === 'separate' ? ArrowSquareOut : SquareSplitHorizontal;
  return (
    <div
      ref={ghostRef}
      className="pointer-events-none fixed z-50 flex max-w-[220px] items-center gap-1.5 rounded-[5px] border border-border-strong bg-[color:var(--color-tab-active-bg)] px-2 py-1 text-fg-prominent shadow-[var(--shadow-float)]"
      // Off-screen until the first pointer move places it beside the cursor.
      style={{ left: -9999, top: -9999, fontSize: 'var(--font-size-sm)' }}
    >
      <TabIcon size={ICON_SIZE.sm} className="shrink-0" />
      <span className="min-w-0 truncate font-medium">{tab.label}</span>
      {intent && (
        <span className="flex shrink-0 items-center gap-1 rounded-row bg-[color:color-mix(in_srgb,var(--accent-link)_18%,transparent)] px-1.5 text-accent-link" style={{ fontSize: 'var(--font-size-xs)' }}>
          <IntentIcon size={ICON_SIZE.xs} weight="bold" />
          {INTENT_LABELS[intent]}
        </span>
      )}
    </div>
  );
}

/** Dashed accent outline a card shows while a dragged tab would join it. */
export const JOIN_TARGET_CLASS = 'outline-dashed outline-1 outline-offset-2 outline-[color:var(--accent-link)]';
