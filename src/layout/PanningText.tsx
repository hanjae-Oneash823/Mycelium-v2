import { useEffect } from 'react';
import { useWidthValue } from './useElementWidth';

const START_PAUSE_MS = 2000;
const END_PAUSE_MS = 1200;
const PAN_PX_PER_S = 30;
/** Widths are rounded, so a 1px overflow can be noise. */
const MIN_OVERFLOW_PX = 2;

function readOverflow(width: number, element: HTMLElement) {
  const overflow = (element.firstElementChild as HTMLElement).offsetWidth - width;
  return overflow >= MIN_OVERFLOW_PX ? overflow : 0;
}

/** One line of centered text. When it doesn't fit, it rests at its start, slides to show its end,
 *  and slides back, on repeat. The parent clips it. Give it `key={text}` so new text is measured afresh. */
export function PanningText({ text }: { text: string }) {
  const { ref, value: overflow } = useWidthValue<HTMLSpanElement, number>(0, readOverflow);

  useEffect(() => {
    const label = ref.current?.firstElementChild;
    if (!label || overflow === 0) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const travelMs = (overflow / PAN_PX_PER_S) * 1000;
    const duration = START_PAUSE_MS + travelMs + END_PAUSE_MS + travelMs;
    const start = 'translateX(0)';
    const end = `translateX(${-overflow}px)`;
    const animation = label.animate(
      [
        { transform: start, offset: 0 },
        { transform: start, offset: START_PAUSE_MS / duration, easing: 'ease-in-out' },
        { transform: end, offset: (START_PAUSE_MS + travelMs) / duration },
        { transform: end, offset: (START_PAUSE_MS + travelMs + END_PAUSE_MS) / duration, easing: 'ease-in-out' },
        { transform: start, offset: 1 },
      ],
      { duration, iterations: Infinity },
    );
    return () => animation.cancel();
  }, [ref, overflow]);

  return (
    <span ref={ref} className="flex w-full min-w-0 [justify-content:safe_center]">
      <span className="shrink-0 whitespace-nowrap">{text}</span>
    </span>
  );
}
