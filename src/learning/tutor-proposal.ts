import { LIMITS, type QueueSettings } from "./queue-model";

const PATCH_KEYS = ["workers", "limit", "traffic", "retry"] as const;

export function applyTutorPatch(current: QueueSettings, patch: Partial<QueueSettings>): QueueSettings | null {
  const keys = Object.keys(patch);
  if (keys.length === 0 || keys.some((key) => !PATCH_KEYS.includes(key as (typeof PATCH_KEYS)[number]))) return null;
  const next: QueueSettings = { ...current, ...patch };
  if (!Number.isInteger(next.workers) || next.workers < 1 || next.workers > 12) return null;
  if (!LIMITS.includes(next.limit)) return null;
  if (next.traffic !== "steady" && next.traffic !== "burst") return null;
  if (typeof next.retry !== "boolean") return null;
  return next;
}

export function previewTutorPatch(current: QueueSettings, patch: Partial<QueueSettings>): string[] {
  const next = applyTutorPatch(current, patch);
  if (!next) return [];
  const lines: string[] = [];
  if (next.workers !== current.workers) lines.push(`${next.workers} workers`);
  if (next.limit !== current.limit) lines.push(next.limit === null ? "no limit" : `limit ${next.limit}`);
  if (next.traffic !== current.traffic) lines.push(next.traffic === "burst" ? "10 s burst" : "steady traffic");
  if (next.retry !== current.retry) lines.push(next.retry ? "retries on" : "retries off");
  return lines;
}

export function proposalIsLive(proposalGeneration: number, currentGeneration: number): boolean {
  return proposalGeneration === currentGeneration;
}

/** Apply a show action only in the lesson context that created it. */
export function proposalMayApply(input: {
  proposalGeneration: number;
  currentGeneration: number;
  step: string;
  interviewClosed: boolean;
  referenceOpen: boolean;
}): boolean {
  return proposalIsLive(input.proposalGeneration, input.currentGeneration)
    && input.step === "fix"
    && !input.interviewClosed
    && !input.referenceOpen;
}
