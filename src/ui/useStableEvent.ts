import { useCallback, useRef } from 'react';

/** A function whose identity never changes but which always calls the latest
 *  `fn`, so a memoized child given it doesn't re-render when its parent does. */
export function useStableEvent<Args extends unknown[], Result>(fn: (...args: Args) => Result): (...args: Args) => Result {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  return useCallback((...args: Args) => fnRef.current(...args), []);
}
