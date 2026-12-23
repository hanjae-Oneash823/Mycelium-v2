export interface QuietTimers {
  /** Runs `work` once the quiet time passes without another request for `key`; a new request replaces the waiting one. */
  schedule: (key: string, work: () => void) => void;
  cancel: (key: string) => void;
  cancelAll: () => void;
}

export function createQuietTimers(quietMs: number): QuietTimers {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  function cancel(key: string): void {
    clearTimeout(timers.get(key));
    timers.delete(key);
  }

  return {
    schedule(key, work) {
      cancel(key);
      timers.set(key, setTimeout(() => {
        timers.delete(key);
        work();
      }, quietMs));
    },
    cancel,
    cancelAll: () => [...timers.keys()].forEach(cancel),
  };
}
