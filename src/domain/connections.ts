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

const CAN_REACH: Record<Role, string> = {
  source: "an edge, compute, queue, control, or agent component",
  browser: "the page UI or an edge component",
  edge: "another edge component, compute, a queue, cache, data store, replica, control, or agent component",
  compute: "compute, a queue, cache, data store, replica, control, agent, safety, or model component",
  queue: "compute, another queue, an agent component, or a browser consumer",
  cache: "another cache, a data store, or a replica",
  data: "a replica, standby, or queue",
  replica: "a queue",
  control: "an edge, compute, queue, cache, data store, control, or agent component",
  agent: "an agent, model, retrieval, safety, data, cache, queue, compute, or control component",
  model: "a trace collector",
  retrieval: "another retrieval component, a model, data store, or cache",
  safety: "another safety component, an agent, or compute",
  ui: "another UI component, an edge component, or a cache",
};

const TARGET_LIMIT: Record<Role, string> = {
  source: "A request source starts traffic and does not receive connections.",
  browser: "A browser starts the page flow and does not receive this connection.",
  edge: "An edge component accepts traffic from a client, browser, edge, or control component.",
  compute: "Compute accepts work from a client, edge, queue, compute, control, agent, or safety component.",
  queue: "A queue accepts work from a component that produces jobs.",
  cache: "A cache is called after a component already has the request.",
  data: "A data store is called by compute, cache, an edge, control, agent, or retrieval component.",
  replica: "A replica or standby attaches to a primary database or a reader of stored data.",
  control: "A control component sits on a request or agent path.",
  agent: "An agent component is reached from a client, edge, queue, compute, control, or agent.",
  model: "A model is called by an agent or by compute that already accepted the request.",
  retrieval: "Retrieval components are called from an agent path.",
  safety: "A safety component sits on an agent or compute path before a side effect.",
  ui: "Browser UI components connect from the browser or from other UI components.",
};

export function connectionError(
  source: Pick<ArchitectureNode, "type" | "label">,
  target: Pick<ArchitectureNode, "type" | "label">,
): string | null {
  const sourceRole = ROLE[source.type];
  const targetRole = ROLE[target.type];
  if (ALLOWED[sourceRole].includes(targetRole)) return null;
  return `${source.label} cannot connect to ${target.label}. ${source.label} can connect to ${CAN_REACH[sourceRole]}. ${TARGET_LIMIT[targetRole]}`;
}

export function canConnect(sourceType: ComponentType, targetType: ComponentType): boolean {
  return connectionError({ type: sourceType, label: sourceType }, { type: targetType, label: targetType }) === null;
}
