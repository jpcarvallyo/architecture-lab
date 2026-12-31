import {
  ARRIVALS,
  BURST_SECONDS,
  GOAL_SECONDS,
  QUIET_ARRIVALS,
  type QueueRun,
  type QueueSettings,
} from "./queue-model";

export const QUEUE_SLOTS = 10;
export const UNLIMITED_SLOT_JOBS = 1000;

export function slotCapacity(limit: number | null): number {
  return limit === null ? UNLIMITED_SLOT_JOBS : Math.max(1, limit / QUEUE_SLOTS);
}

export function filledSlots(waiting: number, limit: number | null): number {
  return Math.min(QUEUE_SLOTS, Math.ceil(waiting / slotCapacity(limit)));
}

export function queueTone(run: QueueRun): "load" | "neutral" {
  return run.longestWait > GOAL_SECONDS ? "load" : "neutral";
}

export function fixChartMax(longestWait: number): number {
  return Math.max(4, longestWait * 1.2);
}

export function slotLabel(settings: QueueSettings): string {
  return settings.limit === null ? "no limit" : `limit ${settings.limit}`;
}

/** Jobs that left the queue in the second that ends at `second`. */
export function finishedPerSecond(run: QueueRun, second: number): number {
  const index = Math.min(Math.max(second, 0), run.waiting.length - 1);
  if (index === 0) return 0;
  const before = run.waiting[index - 1] ?? 0;
  const after = run.waiting[index] ?? 0;
  const accepted = Math.max(0, (run.attempts[index - 1] ?? 0) - (run.refused[index - 1] ?? 0));
  return Math.max(0, before + accepted - after);
}

export function arrivingNote(settings: QueueSettings, run: QueueRun, second: number): string {
  const index = Math.min(Math.max(second, 0), 60);
  const arriving = run.attempts[index] ?? 0;
  if (settings.retry && arriving > freshArrivals(settings, index) + 0.01) return "with retries";
  return "new jobs";
}

function freshArrivals(settings: QueueSettings, second: number): number {
  return settings.traffic === "burst" && second >= BURST_SECONDS ? QUIET_ARRIVALS : ARRIVALS;
}
