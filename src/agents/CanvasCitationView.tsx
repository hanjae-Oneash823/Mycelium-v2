// A canvas citation's popup body: the whole board, read-only, centered on the cited card or group.
import { groupFrames } from '../canvas/groupGeometry';
import { unionRects } from '../canvas/minimapGeometry';
import { tint } from '../canvas/CanvasThumbnail';
import type { CanvasCardContent, CanvasDocument } from '../vault/canvasTypes';
import { parseCanvasDocument } from '../vault/parseCanvas';
import { canvasTarget } from './citationTarget';
import { FOCUS_CLASS, Message, focusProps, useFile, useScrollToFocus } from './CitationFullView';

/** World px of empty board kept round the cards. */
const BOARD_PADDING = 40;
/** Fit the board to the popup's width, but never below this, so card text stays readable (the popup scrolls). */
const MIN_SCALE = 0.45;
const MAX_SCALE = 1;
/** World px the focus outline stands off its card or group. */
const FOCUS_OUTSET = 8;

const fileName = (path: string) => path.replace(/^.*\//, '');

function cardText(content: CanvasCardContent): string {
  switch (content.type) {
    case 'inline':
      return [content.title, content.body].filter(Boolean).join('\n');
    case 'title':
    case 'sticky':
    case 'warning':
      return content.text;
    case 'ghost':
      return content.title;
    case 'image':
      return content.caption ?? fileName(content.path);
    default:
      return fileName(content.path);
  }
}

function Board({ doc, locator, width }: { doc: CanvasDocument; locator: string; width: number }) {
  const ref = useScrollToFocus<HTMLDivElement>(true, 'center');
  const { cards, arrows, groups } = doc;
  const cardBounds = unionRects(cards);
  const bounds = {
    x: cardBounds.x - BOARD_PADDING,
    y: cardBounds.y - BOARD_PADDING,
    w: cardBounds.w + 2 * BOARD_PADDING,
    h: cardBounds.h + 2 * BOARD_PADDING,
  };
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, width / bounds.w));
  const frames = groupFrames(cards, groups);
  const centers = new Map(cards.map((card) => [card.id, { x: card.x + card.w / 2 - bounds.x, y: card.y + card.h / 2 - bounds.y }]));
  const target = canvasTarget(locator);
  const focus = target?.kind === 'card' ? cards.find((card) => card.id === target.id) : target ? frames.get(target.id) : undefined;

  return (
    <div ref={ref} className="relative mx-auto shrink-0" style={{ width: bounds.w * scale, height: bounds.h * scale }}>
      <div className="absolute left-0 top-0 origin-top-left" style={{ width: bounds.w, height: bounds.h, transform: `scale(${scale})` }}>
        <svg className="absolute inset-0" width={bounds.w} height={bounds.h} aria-hidden>
          {arrows.map((arrow) => {
            const from = centers.get(arrow.fromCardId);
            const to = centers.get(arrow.toCardId);
            return from && to ? <line key={arrow.id} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--fg-faint)" strokeWidth={1.5} /> : null;
          })}
        </svg>
        {groups.map((group) => {
          const frame = frames.get(group.id);
          if (!frame) return null;
          return (
            <div
              key={group.id}
              className="absolute rounded-row border border-dashed border-[color-mix(in_srgb,var(--accent-link)_50%,transparent)]"
              style={{ left: frame.x - bounds.x, top: frame.y - bounds.y, width: frame.w, height: frame.h }}
            >
              <span className="absolute -top-6 left-1 truncate text-fg-muted">{group.label}</span>
            </div>
          );
        })}
        {cards.map((card) => (
          <div
            key={card.id}
            className={`absolute overflow-hidden whitespace-pre-line break-words rounded-row border bg-bg-packet px-2.5 py-2 ${card.content.type === 'title' ? 'text-lg font-semibold text-fg-prominent' : 'text-fg'}`}
            style={{ left: card.x - bounds.x, top: card.y - bounds.y, width: card.w, height: card.h, borderColor: tint(card.content) }}
          >
            {cardText(card.content)}
          </div>
        ))}
        {focus && (
          <div
            {...focusProps}
            className={`pointer-events-none absolute ${FOCUS_CLASS} ring-2`}
            style={{
              left: focus.x - bounds.x - FOCUS_OUTSET,
              top: focus.y - bounds.y - FOCUS_OUTSET,
              width: focus.w + 2 * FOCUS_OUTSET,
              height: focus.h + 2 * FOCUS_OUTSET,
            }}
          />
        )}
      </div>
    </div>
  );
}

export function CanvasCitationView({ absolutePath, locator, width }: { absolutePath: string; locator: string; width: number }) {
  const loaded = useFile(absolutePath, parseCanvasDocument);
  if (loaded.state === 'loading') return <Message>Loading…</Message>;
  if (loaded.state === 'error') return <Message>Canvas not found.</Message>;
  if (loaded.value.cards.length === 0) return <Message>Empty canvas.</Message>;
  return <Board doc={loaded.value} locator={locator} width={width} />;
}
