import { type RefObject, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { liveWidth } from '../layout/liveResize';
import { SIDEBAR_TOGGLE_MS, usePanelLayoutStore } from '../layout/panelLayoutStore';
import { currentMessage, messageLabel } from './sentMessages';

/** Space kept above a message scrolled to, so it doesn't touch the list's top edge. */
const SCROLL_MARGIN_PX = 12;
/** Gap between the floating index and the sidebar's left edge. */
const SIDEBAR_GAP_PX = 6;
/** Written live by the right sidebar's resize drag (Sidebar.tsx). */
const SIDEBAR_WIDTH_VAR = '--width-sidebar-right';
/** How far the floating index slides while fading in/out. */
const SLIDE_PX = 12;
/** Fewer sent messages than this: nothing to navigate, no index. */
const MIN_MESSAGES = 2;

export interface SentMessage {
  id: string;
  text: string;
}

interface MessageIndexProps {
  /** The scrolling message list; each sent message in it carries `data-user-message={id}`. */
  listRef: RefObject<HTMLDivElement | null>;
  messages: readonly SentMessage[];
}

interface Anchor {
  /** Distance from the viewport's right edge to the sidebar's right edge, plus the gap; the sidebar's
   *  width is added in CSS (below) so a drag-resize moves the index in the same frame, not a render later. */
  edgeOffset: number;
  /** Vertical center of the message list. */
  centerY: number;
}

/** In the right sidebar the index floats outside it, left of its edge; null in the full agents view
 *  (or while this chat is hidden), where it stays inside the chat. */
function sidebarAnchor(list: HTMLElement): Anchor | null {
  if (list.closest('.main-agent-pane') || list.getClientRects().length === 0) return null;
  const aside = list.closest('aside');
  if (!aside) return null;
  const listRect = list.getBoundingClientRect();
  return {
    edgeOffset: window.innerWidth - aside.getBoundingClientRect().right + SIDEBAR_GAP_PX,
    centerY: listRect.top + listRect.height / 2,
  };
}

function messageTops(list: HTMLElement, messages: readonly SentMessage[]): number[] {
  const listTop = list.getBoundingClientRect().top;
  return messages.map((message) => {
    const element = list.querySelector(`[data-user-message="${CSS.escape(message.id)}"]`);
    return element ? element.getBoundingClientRect().top - listTop + list.scrollTop : Number.POSITIVE_INFINITY;
  });
}

/** One short line per sent message at the chat's left edge; the one being read is longer.
 *  Hover a line for the message's first line, click it to scroll there.
 *  ponytail: every line is drawn; a chat with ~100+ messages outgrows the pane (cap and window it then). */
export function MessageIndex({ listRef, messages }: MessageIndexProps) {
  const [current, setCurrent] = useState(messages.length - 1);
  const [hovered, setHovered] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const isReduced = useReducedMotion() ?? false;
  const isRightSidebarOpen = usePanelLayoutStore((state) => state.isRightSidebarOpen);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      setCurrent(currentMessage(messageTops(list, messages), list));
      setAnchor(sidebarAnchor(list));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    list.addEventListener('scroll', schedule, { passive: true });
    // The aside is observed too, so the edge offset and vertical center stay current after layout changes.
    const resize = new ResizeObserver(schedule);
    resize.observe(list);
    const aside = list.closest('aside');
    if (aside) resize.observe(aside);
    window.addEventListener('resize', schedule);
    return () => {
      list.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [listRef, messages]);

  if (messages.length < MIN_MESSAGES) return null;
  const isFloating = anchor !== null;

  const goTo = (index: number) => {
    const list = listRef.current;
    const top = list ? messageTops(list, messages)[index] : Number.POSITIVE_INFINITY;
    if (!list || !Number.isFinite(top)) return;
    list.scrollTo({ top: Math.max(0, top - SCROLL_MARGIN_PX), behavior: isReduced ? 'auto' : 'smooth' });
  };

  const lines = (
    <nav
      aria-label="Your messages"
      className={isFloating ? 'flex flex-col items-end' : 'absolute left-3 top-1/2 z-10 flex -translate-y-1/2 flex-col'}
      onMouseLeave={() => setHovered(null)}
    >
      {messages.map((message, index) => {
        const isCurrent = index === current;
        const isNextToCurrent = Math.abs(index - current) === 1;
        const label = messageLabel(message.text);
        return (
          <button
            key={message.id}
            type="button"
            aria-label={`Go to: ${label}`}
            aria-current={isCurrent ? 'true' : undefined}
            onClick={() => goTo(index)}
            onMouseEnter={() => setHovered(index)}
            onFocus={() => setHovered(index)}
            onBlur={() => setHovered(null)}
            className={`group relative flex h-2.5 w-8 items-center ${isFloating ? 'justify-end' : ''}`}
          >
            <span
              aria-hidden
              className={`block h-[3px] rounded-full transition-[width,background-color] duration-[400ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
                isCurrent ? 'w-6 bg-fg-muted' : isNextToCurrent ? 'w-4 bg-fg-faint' : 'w-3 bg-fg-faint'
              } group-hover:bg-fg-prominent`}
            />
            {hovered === index && (
              <span
                role="tooltip"
                className={`pointer-events-none absolute top-1/2 ${isFloating ? 'right-full mr-2' : 'left-full ml-2'} max-w-[300px] -translate-y-1/2 truncate whitespace-nowrap rounded-chat border border-border-subtle bg-[var(--color-panel-bg)] px-2 py-1 text-fg-muted shadow-[var(--shadow-float)]`}
                style={{ fontSize: 'var(--font-size-xs)' }}
              >
                {label}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );

  if (!isFloating) return lines;
  // Portaled to the body so it sits above everything, outside the sidebar's clipping.
  return createPortal(
    <AnimatePresence>
      {isRightSidebarOpen && (
        <motion.div
          key="message-index"
          data-live-width={SIDEBAR_WIDTH_VAR}
          className="fixed z-[100]"
          // y via framer, not a class: framer owns this element's transform.
          style={{ right: `calc(${liveWidth(SIDEBAR_WIDTH_VAR)} + ${anchor.edgeOffset}px)`, top: anchor.centerY, y: '-50%' }}
          initial={{ opacity: 0, x: isReduced ? 0 : SLIDE_PX }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: isReduced ? 0 : SLIDE_PX }}
          transition={{ duration: SIDEBAR_TOGGLE_MS / 1000, ease: [0.32, 0.72, 0, 1] }}
        >
          {lines}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
