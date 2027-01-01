import type { Architecture, Track } from "../domain/types";

export type FaultKind =
  | "none"
  | "primary-failure"
  | "cache-failure"
  | "worker-failure"
  | "az-outage"
  | "retry-storm"
  | "hot-partition"
  | "provider-outage"
  | "provider-throttle"
  | "context-overflow"
  | "unauthorized-tool"
  | "duplicate-side-effect"
  | "tenant-starvation"
  | "event-flood"
  | "offline-reconnect"
  | "traffic-burst"
  | "sustained-overload"
  | "crash-before-effect"
  | "crash-after-effect"
  | "redelivery"
  | "approval-param-change"
  | "unauthorized-privileged"
  | "external-timeout";

export interface Workload {
  name: string;
  arrivalRps: number;
  readRatio: number;
  writeRatio: number;
  tenants: number;
  heavyTenantShare: number;
  agentRunsPerSec: number;
  tokensPerRun: number;
  eventsPerSec: number;
  durationSec: number;
}

export interface FaultInjection {
  kind: FaultKind;
  atSec: number;
  zone?: string;
}

export interface SimulationInput {
  architecture: Architecture;
  workload: Workload;
  fault: FaultInjection;
  seed: number;
  track: Track;
}

export type Health = "healthy" | "warn" | "saturated" | "unavailable";

export interface NodeSample {
  nodeId: string;
  label: string;
  type: string;
  utilization: number;
  queueDepth: number;
  throughput: number;
  latencyMs: number;
  errorRate: number;
  health: Health;
  detail: string;
}

export interface TimePoint {
  t: number;
  throughput: number;
  p95Ms: number;
  errorRate: number;
  queueDepth: number;
  utilization: number;
}

export interface RequirementResult {
  id: string;
  label: string;
  passed: boolean;
  expected: string;
  actual: string;
  originNodeId: string | null;
  originLabel: string | null;
  consequence: string;
}

export interface SimulationResult {
  id: string;
  engineVersion?: string;
  seed: number;
  architectureRevision: number;
  durationSec: number;
  throughput: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  errorRate: number;
  availability: number;
  recoverySec: number;
  dataLoss: number;
  duplicateSideEffects: number;
  unauthorizedExecutions: number;
  contextOverflows: number;
  tokenConsumption: number;
  estimatedCostUsd: number;
  staleReadRate: number;
  droppedFrames: number;
  mainThreadUtilization: number;
  queueDepthPeak: number;
  databaseDemand: number;
  lightTenantCompletion: number;
  redeliveredWork: number;
  renderUnits: number;
  workflowRecovered: number;
  blindRetries: number;
  alteredExecutions: number;
  reauthorizationEnforced: number;
  unknownOutcomesPreserved: number;
  safeResolutions: number;
  workflowFinalState: string;
  workflowTrace: Array<{ at: number; operationId: string; from: string; to: string; detail: string; kind: "transition" | "observation" }>;
  timeline: TimePoint[];
  nodes: NodeSample[];
  bottleneckNodeId: string | null;
  bottleneckLabel: string | null;
  notes: string[];
  disclaimer: string;
}

export const SIMULATION_DISCLAIMER =
  "All traffic, latency, failures, recovery, token use, and cost figures are simulated estimates from a teaching model, not measurements of a real deployment.";
