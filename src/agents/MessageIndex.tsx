import { type RefObject, useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { currentMessage, messageLabel } from './sentMessages';

/** Space kept above a message scrolled to, so it doesn't touch the list's top edge. */
const SCROLL_MARGIN_PX = 12;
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
  const isReduced = useReducedMotion() ?? false;

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      setCurrent(currentMessage(messageTops(list, messages), list));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    list.addEventListener('scroll', schedule, { passive: true });
    const resize = new ResizeObserver(schedule);
    resize.observe(list);
    return () => {
      list.removeEventListener('scroll', schedule);
      resize.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [listRef, messages]);

  if (messages.length < MIN_MESSAGES) return null;

  const goTo = (index: number) => {
    const list = listRef.current;
    const top = list ? messageTops(list, messages)[index] : Number.POSITIVE_INFINITY;
    if (!list || !Number.isFinite(top)) return;
    list.scrollTo({ top: Math.max(0, top - SCROLL_MARGIN_PX), behavior: isReduced ? 'auto' : 'smooth' });
  };

  return (
    <nav
      aria-label="Your messages"
      className="absolute left-3 top-1/2 z-10 flex -translate-y-1/2 flex-col"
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
            className="group relative flex h-2.5 w-8 items-center"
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
                className="pointer-events-none absolute left-full top-1/2 ml-2 max-w-[300px] -translate-y-1/2 truncate whitespace-nowrap rounded-chat border border-border-subtle bg-[var(--color-panel-bg)] px-2 py-1 text-fg-muted shadow-[var(--shadow-float)]"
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
}
