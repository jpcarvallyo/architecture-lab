export const TRACKS = ["distributed", "agentic", "frontend"] as const;
export type Track = (typeof TRACKS)[number];

export const DIFFICULTIES = ["foundational", "intermediate", "senior", "staff"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const INTERVIEW_MODES = ["guided", "tutor", "interview", "sandbox", "drill"] as const;
export type InterviewMode = (typeof INTERVIEW_MODES)[number];

export const COMPONENT_TYPES = [
  "client",
  "api-gateway",
  "load-balancer",
  "app-server",
  "postgres",
  "read-replica",
  "db-standby",
  "sharded-db",
  "redis-cache",
  "cdn",
  "object-storage",
  "message-queue",
  "event-stream",
  "pubsub",
  "worker",
  "scheduler",
  "rate-limiter",
  "circuit-breaker",
  "distributed-lock",
  "search-index",
  "websocket-gateway",
  "sse-gateway",
  "llm-provider",
  "agent-harness",
  "agent-orchestrator",
  "specialized-agent",
  "model-router",
  "tool-registry",
  "semantic-retrieval",
  "mcp-server",
  "rag-retriever",
  "embedding-model",
  "vector-db",
  "context-manager",
  "memory-store",
  "workflow-engine",
  "checkpoint-store",
  "approval-gate",
  "rbac-service",
  "tool-execution",
  "idempotency-store",
  "evaluation-engine",
  "llm-judge",
  "deterministic-validator",
  "guardrail",
  "token-budget",
  "trace-collector",
  "prompt-injection-detector",
  "dead-letter-queue",
  "artifact-registry",
  "browser-client",
  "react-app",
  "component-subtree",
  "global-store",
  "selector-store",
  "server-state-cache",
  "virtualized-list",
  "web-worker",
  "service-worker",
  "indexeddb",
  "stream-consumer",
  "event-buffer",
  "render-scheduler",
  "collaborative-editor",
  "offline-sync",
  "optimistic-updates",
] as const;

export type ComponentType = (typeof COMPONENT_TYPES)[number];

export type ComponentFamily =
  | "ingress"
  | "edge"
  | "compute"
  | "data"
  | "cache"
  | "messaging"
  | "control"
  | "agent"
  | "safety"
  | "frontend";

export type EdgeKind = "sync" | "async";
export type BoundaryKind = "none" | "trust" | "tenant" | "zone" | "ownership";

export interface Position {
  x: number;
  y: number;
}

/** Typed configuration. Fields that do not apply to a component stay at catalog defaults and are hidden in the inspector. */
export interface ComponentConfig {
  replicas: number;
  capacityPerReplica: number;
  maxConcurrency: number;
  processingMs: number;
  memoryMb: number;
  cacheHitRate: number;
  cacheTtlSec: number;
  queueDepthLimit: number;
  retryPolicy: "none" | "bounded" | "exponential";
  maxRetries: number;
  availabilityZone: string;
  tokenThroughput: number;
  contextCapacity: number;
  costPerOperation: number;
  failureProbability: number;
  maxRenderHz: number;
  readCapacity: number;
  writeCapacity: number;
  connectionPool: number;
  replicationLagMs: number;
  shards: number;
  hotKeyShare: number;
  requestCoalescing: boolean;
  stampedeProtection: boolean;
  visibilityTimeoutSec: number;
  scheduling: "fifo" | "priority" | "fair";
  perTenantLimit: number;
  admissionControl: boolean;
  requestsPerMinute: number;
  tokensPerMinute: number;
  exposedTools: number;
  toolSchemaTokens: number;
  retrievalRelevance: number;
  semanticDiscovery: boolean;
  permissionFilter: boolean;
  bindsApprovalToArgs: boolean;
  approvalTtlSec: number;
  idempotencyEnabled: boolean;
  checkpointEnabled: boolean;
  fairScheduling: boolean;
  tokenBudget: number;
  falsePositiveRate: number;
  falseNegativeRate: number;
  subscriptionMode: "global" | "selector" | "colocated";
  virtualized: boolean;
  batchEvents: boolean;
  offloadToWorker: boolean;
  mountedComponents: number;
  subscribersPerEvent: number;
  failoverSec: number;
  circuitOpen: boolean;
}

export interface ArchitectureNode {
  id: string;
  type: ComponentType;
  label: string;
  position: Position;
  config: ComponentConfig;
  groupId: string | null;
  trustZone: string;
  tenantScope: string;
  dataOwner: string;
}

export interface ArchitectureEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  label: string;
  boundary: BoundaryKind;
}

export interface ArchitectureGroup {
  id: string;
  label: string;
  nodeIds: string[];
}

export interface Architecture {
  id: string;
  revision: number;
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  groups: ArchitectureGroup[];
}

export type ArchitectureCommand =
  | { type: "add_component"; componentType: ComponentType; label?: string; position?: Position }
  | { type: "update_component"; nodeId: string; label?: string; config?: Partial<ComponentConfig>; trustZone?: string; tenantScope?: string; dataOwner?: string }
  | { type: "remove_component"; nodeId: string }
  | { type: "connect_components"; sourceId: string; targetId: string; kind?: EdgeKind; label?: string; boundary?: BoundaryKind }
  | { type: "disconnect_components"; edgeId: string }
  | { type: "move_component"; nodeId: string; position: Position }
  | { type: "layout_diagram" }
  | { type: "clone_component"; nodeId: string }
  | { type: "group_components"; nodeIds: string[]; label: string }
  | { type: "label_edge"; edgeId: string; label: string; kind?: EdgeKind; boundary?: BoundaryKind }
  | { type: "replace_architecture"; architecture: Architecture };

export interface CommandResult {
  ok: boolean;
  architecture: Architecture;
  error?: string;
  createdId?: string;
}

export interface CatalogEntry {
  type: ComponentType;
  label: string;
  family: ComponentFamily;
  track: Track | "shared";
  summary: string;
  fields: Array<keyof ComponentConfig>;
  defaults: Partial<ComponentConfig>;
}
