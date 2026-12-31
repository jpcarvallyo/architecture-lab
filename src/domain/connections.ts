import type { ArchitectureNode, ComponentType } from "./types";

type Role =
  | "source"
  | "browser"
  | "edge"
  | "compute"
  | "queue"
  | "cache"
  | "data"
  | "replica"
  | "control"
  | "agent"
  | "model"
  | "retrieval"
  | "safety"
  | "ui";

const ROLE: Record<ComponentType, Role> = {
  client: "source",
  "browser-client": "browser",
  "api-gateway": "edge",
  "load-balancer": "edge",
  "websocket-gateway": "edge",
  "sse-gateway": "edge",
  cdn: "edge",
  "rate-limiter": "edge",
  "app-server": "compute",
  worker: "compute",
  "message-queue": "queue",
  "event-stream": "queue",
  pubsub: "queue",
  "dead-letter-queue": "queue",
  "redis-cache": "cache",
  "server-state-cache": "cache",
  postgres: "data",
  "sharded-db": "data",
  "object-storage": "data",
  "search-index": "data",
  "vector-db": "data",
  "memory-store": "data",
  "checkpoint-store": "data",
  "artifact-registry": "data",
  "read-replica": "replica",
  "db-standby": "replica",
  scheduler: "control",
  "circuit-breaker": "control",
  "distributed-lock": "control",
  "trace-collector": "control",
  "agent-harness": "agent",
  "agent-orchestrator": "agent",
  "specialized-agent": "agent",
  "workflow-engine": "agent",
  "tool-execution": "agent",
  "mcp-server": "agent",
  "model-router": "agent",
  "llm-provider": "model",
  "embedding-model": "model",
  "rag-retriever": "retrieval",
  "semantic-retrieval": "retrieval",
  "tool-registry": "retrieval",
  "context-manager": "retrieval",
  "approval-gate": "safety",
  "rbac-service": "safety",
  "evaluation-engine": "safety",
  "llm-judge": "safety",
  "deterministic-validator": "safety",
  guardrail: "safety",
  "token-budget": "safety",
  "prompt-injection-detector": "safety",
  "idempotency-store": "data",
  "react-app": "ui",
  "component-subtree": "ui",
  "global-store": "ui",
  "selector-store": "ui",
  "virtualized-list": "ui",
  "web-worker": "ui",
  "service-worker": "ui",
  indexeddb: "ui",
  "stream-consumer": "ui",
  "event-buffer": "ui",
  "render-scheduler": "ui",
  "collaborative-editor": "ui",
  "offline-sync": "ui",
  "optimistic-updates": "ui",
};

const ALLOWED: Record<Role, readonly Role[]> = {
  source: ["edge", "compute", "queue", "control", "agent"],
  browser: ["ui", "edge"],
  edge: ["edge", "compute", "queue", "cache", "data", "replica", "control", "agent"],
  compute: ["compute", "queue", "cache", "data", "replica", "control", "agent", "safety", "model"],
  queue: ["compute", "queue", "agent", "ui"],
  cache: ["cache", "data", "replica"],
  data: ["replica", "queue"],
  replica: ["queue"],
  control: ["edge", "compute", "queue", "cache", "data", "control", "agent"],
  agent: ["agent", "model", "retrieval", "safety", "data", "cache", "queue", "compute", "control"],
  model: ["control"],
  retrieval: ["retrieval", "model", "data", "cache"],
  safety: ["safety", "agent", "compute"],
  ui: ["ui", "edge", "cache"],
};

export function connectionRole(type: ComponentType): Role {
  return ROLE[type];
}

export function connectionError(
  source: Pick<ArchitectureNode, "type" | "label">,
  target: Pick<ArchitectureNode, "type" | "label">,
): string | null {
  if (ALLOWED[ROLE[source.type]].includes(ROLE[target.type])) return null;
  return `${source.label} cannot connect to ${target.label}`;
}

export function canConnect(sourceType: ComponentType, targetType: ComponentType): boolean {
  return connectionError({ type: sourceType, label: sourceType }, { type: targetType, label: targetType }) === null;
}
