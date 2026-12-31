import type { Health } from "../simulation/types";

export type NodeHealth = Health | "idle";
export type ZoomBand = "full" | "compact" | "block";
export type NodeTone = "neutral" | "load" | "fail";

const QUEUE_TYPES = new Set(["message-queue", "event-stream"]);

export function zoomBand(zoom: number): ZoomBand {
  if (zoom >= 0.75) return "full";
  if (zoom >= 0.45) return "compact";
  return "block";
}

export function isQueueType(componentType: string): boolean {
  return QUEUE_TYPES.has(componentType);
}

export function nodeTone(health: NodeHealth): NodeTone {
  if (health === "saturated") return "load";
  if (health === "unavailable") return "fail";
  return "neutral";
}

export function stateWords(health: NodeHealth): string {
  if (health === "idle") return "not run yet";
  if (health === "healthy") return "healthy";
  if (health === "warn") return "near capacity";
  if (health === "saturated") return "over capacity";
  return "down";
}

export function visibleStateWords(health: NodeHealth): string | null {
  if (health === "idle" || health === "healthy") return null;
  return stateWords(health);
}

export function nodeNameFontPx(zoom: number, preferred: number): number {
  return Math.max(preferred, 11 / Math.max(zoom, 0.2));
}

export function nodeDetailFontPx(zoom: number, preferred: number): number {
  return Math.max(preferred, 10 / Math.max(zoom, 0.2));
}

export function nodeDetailVisible(zoom: number, fontPx: number): boolean {
  return fontPx * zoom >= 10 - 1e-6;
}

export function formatWaiting(queueDepth: number): string {
  return `${Math.round(queueDepth).toLocaleString("en-US")} waiting`;
}

export function formatObservedRate(throughput: number): string {
  const rounded = Math.round(throughput * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, "").replace(/\.$/, "");
  return `${text}/s`;
}

export function replicaLabel(replicas: number): string | null {
  return replicas > 1 ? `×${replicas}` : null;
}

export function replicaStackCount(replicas: number): number {
  return Math.min(3, Math.max(0, replicas - 1));
}

export function gaugeFill(utilization: number): number {
  return Math.min(Math.max(utilization, 0), 2) / 2;
}

export function queueSlots(queueDepth: number): number {
  if (queueDepth <= 0) return 0;
  return Math.min(10, Math.ceil(queueDepth / 1000));
}

export interface NodeMetricInput {
  componentType: string;
  replicas: number;
  health: NodeHealth;
  utilization: number | null;
  throughput: number | null;
  queueDepth: number | null;
}

export function nodeMetric(input: NodeMetricInput): string {
  if (input.health === "unavailable") return "down";
  if (isQueueType(input.componentType)) {
    if (input.queueDepth === null) return `${input.replicas} ${input.replicas === 1 ? "replica" : "replicas"}`;
    return formatWaiting(input.queueDepth);
  }
  if (input.health === "idle" || input.utilization === null) {
    return `${input.replicas} ${input.replicas === 1 ? "replica" : "replicas"}`;
  }
  if (input.health === "saturated") {
    if (input.throughput === null) return "unavailable";
    return formatObservedRate(input.throughput);
  }
  return `${Math.round(input.utilization * 100)}% load`;
}

export function nodeAccessibleName(label: string, health: NodeHealth, metric: string): string {
  return `${label}, ${stateWords(health)}, ${metric}`;
}

export type BlockPattern = "plain" | "hatch" | "cross";

export function blockStateMark(health: NodeHealth): { glyph: string; pattern: BlockPattern } {
  if (health === "idle") return { glyph: "–", pattern: "plain" };
  if (health === "healthy") return { glyph: "·", pattern: "plain" };
  if (health === "warn") return { glyph: "!", pattern: "plain" };
  if (health === "saturated") return { glyph: "▲", pattern: "hatch" };
  return { glyph: "×", pattern: "cross" };
}

export function edgeCaptions(label: unknown, boundary: string | null | undefined): { customLabel: string | null; boundaryName: string | null } {
  const customLabel = typeof label === "string" && label.trim() !== "" ? label : null;
  const boundaryName = boundary && boundary !== "none" ? boundary : null;
  return { customLabel, boundaryName };
}
