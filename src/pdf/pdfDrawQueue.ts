// One shared line for every pdf.js canvas draw, so the page being read never
// competes with the pages around it or with thumbnails.

/** How soon a draw is needed; lower goes first. */
export const DRAW_VISIBLE = 0;
export const DRAW_NEARBY = 1;
export const DRAW_THUMBNAIL = 2;
type Urgency = typeof DRAW_VISIBLE | typeof DRAW_NEARBY | typeof DRAW_THUMBNAIL;

interface DrawJob {
  /** Asked again each time a slot opens, since a waiting page can scroll into view. */
  urgency: () => Urgency;
  run: () => Promise<void>;
}

let waiting: readonly DrawJob[] = [];
/** Running jobs, with the urgency each started at. */
const running = new Map<DrawJob, Urgency>();
let isPumpQueued = false;

function pump(): void {
  isPumpQueued = false;
  for (;;) {
    // The most urgent waiting job starts only if everything running is less urgent than it.
    let limit = Math.min(...running.values());
    let next: { job: DrawJob; urgency: Urgency } | null = null;
    for (const job of waiting) {
      const urgency = job.urgency();
      if (urgency >= limit) continue;
      next = { job, urgency };
      limit = urgency;
    }
    if (!next) return;
    const { job, urgency } = next;
    waiting = waiting.filter((other) => other !== job);
    running.set(job, urgency);
    void job.run().finally(() => release(job));
  }
}

function release(job: DrawJob): void {
  if (running.delete(job)) refreshDrawQueue();
}

/** Starts whatever may start now. Call when a waiting job's urgency changed. Runs in a
 *  microtask, so a batch of cancels and re-adds (a zoom) settles before anything is picked. */
export function refreshDrawQueue(): void {
  if (isPumpQueued) return;
  isPumpQueued = true;
  queueMicrotask(pump);
}

/** Queues a draw; `run` handles its own errors. Returns a cancel that drops the job or, if it
 *  already started, frees its slot (stopping the actual render is up to the caller). */
export function queueDraw(urgency: () => Urgency, run: () => Promise<void>): () => void {
  const job: DrawJob = { urgency, run };
  waiting = [...waiting, job];
  refreshDrawQueue();
  return () => {
    waiting = waiting.filter((other) => other !== job);
    release(job);
  };
}
