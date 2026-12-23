// Shows changes before the database confirms them. Writes and reloads run strictly one at a time, and what
// is shown is always "last known saved data + every change still waiting", so a reload can't undo a newer edit.

export interface Change<T> {
  write: () => Promise<unknown>;
  /** Re-reads everything from the database. */
  read: () => Promise<T>;
  /** The same change made in memory, shown at once. Must be pure: it is replayed after reloads. Omit to show the change only after the reload. */
  apply?: (data: T) => T;
}

/** `next`, but reusing each field of `previous` that holds the same data, so its subscribers don't re-render. */
function keepUnchanged<T extends object>(previous: T, next: T): T {
  const entries = (Object.keys(next) as (keyof T)[]).map((key) =>
    [key, JSON.stringify(previous[key]) === JSON.stringify(next[key]) ? previous[key] : next[key]]);
  return Object.fromEntries(entries) as T;
}

export function createOptimisticQueue<T extends object>(initial: T, publish: (data: T) => void) {
  let saved = initial;
  let waiting: readonly Change<T>[] = [];
  let tail: Promise<void> = Promise.resolve();

  const show = () => publish(waiting.reduce((data, change) => change.apply?.(data) ?? data, saved));

  async function process(change: Change<T>): Promise<void> {
    let failure: { error: unknown } | null = null;
    try {
      await change.write();
      saved = change.apply?.(saved) ?? saved;
    } catch (error) {
      failure = { error };
    }
    waiting = waiting.filter((other) => other !== change);
    // In a burst of shown changes only the last one reloads. A failed write always does: it may have half happened.
    if (failure || !change.apply || waiting.length === 0) {
      try {
        saved = keepUnchanged(saved, await change.read());
      } catch (error) {
        failure ??= { error };
      }
    }
    show();
    if (failure) throw failure.error;
  }

  return {
    /** Resolves once written (and reloaded, if it is the last in line); rejects if that failed, after the change was taken back. */
    run(change: Change<T>): Promise<void> {
      waiting = [...waiting, change];
      if (change.apply) show();
      const done = tail.then(() => process(change));
      tail = done.catch(() => {}); // the caller gets the error; the next change must still run
      return done;
    },
    /** Resolves when every change made so far is finished. */
    settled: (): Promise<void> => tail,
  };
}
