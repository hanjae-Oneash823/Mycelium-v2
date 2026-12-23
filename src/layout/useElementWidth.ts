import { useEffect, useRef, useState } from 'react';

/** A value read from the element's content width, kept up to date as it resizes. The component only
 *  re-renders when the value itself changes, so read a boolean where a threshold is all you need. */
export function useWidthValue<T extends HTMLElement, V extends string | number | boolean>(initial: V, read: (width: number, element: T) => V) {
  const ref = useRef<T>(null);
  const [value, setValue] = useState<V>(initial);
  const readRef = useRef(read);
  readRef.current = read;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setValue(readRef.current(Math.round(entry.contentRect.width), element)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, value };
}

const identity = (width: number) => width;

/** The element's current content width; re-renders on every pixel of a resize. */
export function useElementWidth<T extends HTMLElement>(initialWidth: number) {
  const { ref, value: width } = useWidthValue<T, number>(initialWidth, identity);
  return { ref, width };
}
