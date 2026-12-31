import { GOAL_SECONDS, type QueueRun, type QueueSettings } from "./queue-model";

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
