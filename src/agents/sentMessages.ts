// Which sent message the reader is at, for the message index (MessageIndex.tsx).

/** The reading line sits this far down the visible list: a message above it is "current". */
const ANCHOR_SHARE = 1 / 3;
/** Hover label length, before the ellipsis. */
const LABEL_CHARS = 80;

export interface ListMetrics {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

/** Index of the current message: the last one whose top has passed the reading line.
 *  At the very bottom, the last one whose top is in view, so the newest message can be current.
 *  -1 when there are none. `tops` are in scroll coordinates, in message order. */
export function currentMessage(tops: readonly number[], { scrollTop, clientHeight, scrollHeight }: ListMetrics): number {
  if (tops.length === 0) return -1;
  const isAtBottom = scrollHeight - scrollTop - clientHeight <= 1;
  const line = scrollTop + clientHeight * (isAtBottom ? 1 : ANCHOR_SHARE);
  return tops.reduce((current, top, index) => (top <= line ? index : current), 0);
}

/** A message's first line, cut to LABEL_CHARS. */
export function messageLabel(text: string): string {
  const firstLine = text.trim().split('\n')[0].trim();
  return firstLine.length > LABEL_CHARS ? `${firstLine.slice(0, LABEL_CHARS - 1).trimEnd()}…` : firstLine;
}
