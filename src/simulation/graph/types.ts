import type { ComponentConfig, ComponentType, EdgeKind, BoundaryKind } from "../../domain/types";
import type { SimulationResult } from "../types";

export const ENGINE_VERSION = "graph-timestep-v3";
export const ROUTING_SCHEMA_VERSION = "routing-policy-v2";
export const CONSERVATION_EPSILON = 1e-6;
export const TICK_SEC = 0.5;
export const MAX_PARCELS_PER_TICK = 100_000;
export const MAX_PARCELS_PER_RUN = 1_000_000;
export const MAX_HOPS = 64;

export type DiagnosticCode =
  | "NO_INGRESS"
  | "NO_SUCCESSOR"
  | "AMBIGUOUS_ROUTE"
  | "UNSUPPORTED_CACHE_ROUTE"
  | "UNSUPPORTED_COMPONENT"
  | "ORPHAN_EDGE"
  | "WRITE_TO_REPLICA"
  | "UNMODELED_AGENT_PATH"
  | "NO_FRONTEND_APP";

export type RouteMode =
  | "ingress"
  | "forward"
  | "split"
  | "broadcast"
  | "compete"
  | "cache"
  | "primary"
  | "sink"
  | "reject"
  | "dependency"
  | "staged";

export type TrafficClass = "read" | "write" | "job" | "event" | "agent" | "cache-hit" | "cache-miss";

export type AgentStage =
  | "retrieval"
  | "context"
  | "model"
  | "validation"
  | "queue"
  | "approval"
  | "authorization"
  | "execution"
  | "idempotency"
  | "checkpoint";

export interface SimulationDiagnostic {
  code: DiagnosticCode;
  message: string;
  nodeId: string | null;
  edgeId: string | null;
}

export interface CompiledNode {
  id: string;
  type: ComponentType;
  label: string;
  config: ComponentConfig;
  trustZone: string;
  tenantScope: string;
  dataOwner: string;
  mode: RouteMode;
  successorIds: string[];
}

export interface CompiledEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  boundary: BoundaryKind;
}

export interface CompiledGraph {
  nodes: CompiledNode[];
  edges: CompiledEdge[];
  ingressIds: string[];
  nodeCount: number;
}

export interface CompileResult {
  graph: CompiledGraph | null;
  diagnostics: SimulationDiagnostic[];
}

export interface ConservationReport {
  openingOutstanding: number;
  ingress: number;
  closingOutstanding: number;
  successes: number;
  failures: number;
  maxAbsError: number;
  childOpeningOutstanding: number;
  childIngress: number;
  childClosingOutstanding: number;
  childSuccesses: number;
  childFailures: number;
  childMaxAbsError: number;
}

export interface CapacityGrant {
  producerId: string;
  resourceId: string;
  demand: number;
  grant: number;
  tick: number;
  microstep: number;
}

export interface CohortLatency {
  causationId: string;
  latencyMs: number;
  amount: number;
}

export interface GraphSimulationOutcome {
  engineVersion: typeof ENGINE_VERSION;
  routingSchemaVersion: typeof ROUTING_SCHEMA_VERSION;
  diagnostics: SimulationDiagnostic[];
  result: SimulationResult | null;
  conservation: ConservationReport;
  grants: CapacityGrant[];
  cohortLatencies: CohortLatency[];
  acceptedOriginal: number;
  completedOriginal: number;
  failedOriginal: number;
  pendingOriginal: number;
}
