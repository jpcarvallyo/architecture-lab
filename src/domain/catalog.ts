import { mergeConfig } from "./defaults";
import type { CatalogEntry, ComponentConfig, ComponentType } from "./types";

const computeFields: Array<keyof ComponentConfig> = [
  "replicas",
  "capacityPerReplica",
  "maxConcurrency",
  "processingMs",
  "availabilityZone",
  "failureProbability",
  "costPerOperation",
  "retryPolicy",
  "maxRetries",
];

const dataFields: Array<keyof ComponentConfig> = [
  "replicas",
  "readCapacity",
  "writeCapacity",
  "connectionPool",
  "replicationLagMs",
  "shards",
  "processingMs",
  "availabilityZone",
  "failoverSec",
  "costPerOperation",
];

function entry(
  partial: Omit<CatalogEntry, "defaults"> & { defaults: Partial<ComponentConfig> },
): CatalogEntry {
  return partial;
}

export const CATALOG: CatalogEntry[] = [
  entry({ type: "client", label: "Client", family: "ingress", track: "shared", summary: "Generates user or service requests.", fields: ["capacityPerReplica", "processingMs"], defaults: { capacityPerReplica: 100000, processingMs: 1 } }),
  entry({ type: "api-gateway", label: "API gateway", family: "edge", track: "shared", summary: "Terminates requests, routes, and can enforce admission.", fields: [...computeFields, "admissionControl", "queueDepthLimit"], defaults: { capacityPerReplica: 4000, processingMs: 8, admissionControl: true, queueDepthLimit: 2000 } }),
  entry({ type: "load-balancer", label: "Load balancer", family: "edge", track: "distributed", summary: "Spreads requests across healthy replicas.", fields: computeFields, defaults: { capacityPerReplica: 8000, processingMs: 2 } }),
  entry({ type: "app-server", label: "Application server", family: "compute", track: "distributed", summary: "Stateless request handling. Capacity scales with replicas.", fields: computeFields, defaults: { replicas: 2, capacityPerReplica: 800, processingMs: 25 } }),
  entry({ type: "postgres", label: "PostgreSQL", family: "data", track: "distributed", summary: "Primary database. Writes land here. Reads compete for the same pool.", fields: dataFields, defaults: { readCapacity: 3000, writeCapacity: 800, connectionPool: 100, processingMs: 12, capacityPerReplica: 800 } }),
  entry({ type: "read-replica", label: "Read replica", family: "data", track: "distributed", summary: "Serves reads. Does not accept writes. Replication lag can return stale data.", fields: dataFields, defaults: { replicas: 1, readCapacity: 2500, writeCapacity: 0, replicationLagMs: 200, processingMs: 10 } }),
  entry({ type: "db-standby", label: "Database standby", family: "data", track: "distributed", summary: "Hot standby for failover. Distinct from a read replica: it does not serve normal read traffic.", fields: dataFields, defaults: { readCapacity: 0, writeCapacity: 0, failoverSec: 8, processingMs: 12 } }),
  entry({ type: "sharded-db", label: "Sharded database", family: "data", track: "distributed", summary: "Partitions data. Hot shards can saturate while others stay idle.", fields: [...dataFields, "hotKeyShare"], defaults: { shards: 4, readCapacity: 2000, writeCapacity: 600, hotKeyShare: 0.45, processingMs: 14 } }),
  entry({ type: "redis-cache", label: "Redis cache", family: "cache", track: "shared", summary: "Absorbs repeated reads. Misses, TTL expiry, stampedes, and cache failure change downstream load.", fields: ["replicas", "capacityPerReplica", "cacheHitRate", "cacheTtlSec", "memoryMb", "hotKeyShare", "requestCoalescing", "stampedeProtection", "failureProbability", "costPerOperation"], defaults: { capacityPerReplica: 20000, cacheHitRate: 0.8, cacheTtlSec: 30, memoryMb: 2048, processingMs: 2 } }),
  entry({ type: "cdn", label: "CDN", family: "cache", track: "distributed", summary: "Caches content near readers. Stale objects depend on TTL.", fields: ["cacheHitRate", "cacheTtlSec", "capacityPerReplica", "costPerOperation"], defaults: { cacheHitRate: 0.9, cacheTtlSec: 120, capacityPerReplica: 50000, processingMs: 5 } }),
  entry({ type: "object-storage", label: "Object storage", family: "data", track: "shared", summary: "Stores large artifacts. High read capacity, slower writes.", fields: dataFields, defaults: { readCapacity: 8000, writeCapacity: 1500, processingMs: 40 } }),
  entry({ type: "message-queue", label: "Message queue", family: "messaging", track: "shared", summary: "Buffers work. Depth, visibility timeout, retries, and admission decide whether overload queues or rejects.", fields: ["capacityPerReplica", "queueDepthLimit", "visibilityTimeoutSec", "maxRetries", "retryPolicy", "admissionControl", "scheduling", "perTenantLimit", "processingMs"], defaults: { capacityPerReplica: 10000, queueDepthLimit: 0, visibilityTimeoutSec: 30, maxRetries: 3, retryPolicy: "bounded", processingMs: 2 } }),
  entry({ type: "event-stream", label: "Event stream", family: "messaging", track: "shared", summary: "Durable ordered log. Consumers track offsets; slow consumers fall behind.", fields: ["capacityPerReplica", "queueDepthLimit", "replicas", "processingMs"], defaults: { capacityPerReplica: 20000, replicas: 3, processingMs: 3 } }),
  entry({ type: "pubsub", label: "Pub/sub broker", family: "messaging", track: "distributed", summary: "Fan-out delivery. Duplicate delivery is possible without idempotent consumers.", fields: ["capacityPerReplica", "maxRetries", "processingMs"], defaults: { capacityPerReplica: 15000, processingMs: 3, maxRetries: 2 } }),
  entry({ type: "worker", label: "Background worker", family: "compute", track: "shared", summary: "Consumes queued jobs. A crash returns unfinished work only when a lease or visibility timeout exists.", fields: [...computeFields, "scheduling", "fairScheduling", "perTenantLimit"], defaults: { replicas: 2, capacityPerReplica: 250, processingMs: 40, maxConcurrency: 250 } }),
  entry({ type: "scheduler", label: "Scheduler", family: "control", track: "distributed", summary: "Emits timed work. Bursts can stampede downstream systems.", fields: computeFields, defaults: { capacityPerReplica: 200, processingMs: 5 } }),
  entry({ type: "rate-limiter", label: "Rate limiter", family: "control", track: "shared", summary: "Rejects excess arrivals before they consume scarce capacity.", fields: ["capacityPerReplica", "perTenantLimit", "admissionControl"], defaults: { capacityPerReplica: 2000, perTenantLimit: 200, admissionControl: true, processingMs: 1 } }),
  entry({ type: "circuit-breaker", label: "Circuit breaker", family: "control", track: "distributed", summary: "Stops calling a failing dependency so retries do not amplify an outage.", fields: ["failureProbability", "processingMs", "circuitOpen"], defaults: { processingMs: 1, failureProbability: 0 } }),
  entry({ type: "distributed-lock", label: "Distributed lock", family: "control", track: "distributed", summary: "Serializes conflicting updates. Contention raises latency.", fields: ["capacityPerReplica", "processingMs", "maxConcurrency"], defaults: { capacityPerReplica: 400, processingMs: 8, maxConcurrency: 1 } }),
  entry({ type: "search-index", label: "Search index", family: "data", track: "distributed", summary: "Serves query traffic separately from the system of record.", fields: dataFields, defaults: { readCapacity: 4000, writeCapacity: 400, processingMs: 18 } }),
  entry({ type: "websocket-gateway", label: "WebSocket gateway", family: "edge", track: "shared", summary: "Holds bidirectional connections and fans out events.", fields: [...computeFields], defaults: { capacityPerReplica: 5000, maxConcurrency: 20000, processingMs: 4 } }),
  entry({ type: "sse-gateway", label: "SSE gateway", family: "edge", track: "shared", summary: "Multiplexes server-sent events onto fewer browser connections.", fields: [...computeFields], defaults: { capacityPerReplica: 4000, maxConcurrency: 15000, processingMs: 4 } }),
  entry({ type: "llm-provider", label: "LLM provider", family: "agent", track: "agentic", summary: "External model capacity bounded by RPM, TPM, concurrency, and latency.", fields: ["replicas", "requestsPerMinute", "tokensPerMinute", "maxConcurrency", "processingMs", "tokenThroughput", "contextCapacity", "costPerOperation", "failureProbability", "availabilityZone"], defaults: { requestsPerMinute: 600, tokensPerMinute: 400000, maxConcurrency: 40, processingMs: 900, tokenThroughput: 8000, contextCapacity: 128000, costPerOperation: 0.01 } }),
  entry({ type: "agent-harness", label: "Agent harness", family: "agent", track: "agentic", summary: "Runs the observe-plan-act loop and enforces step budgets.", fields: [...computeFields, "tokenBudget", "maxRetries"], defaults: { replicas: 4, capacityPerReplica: 20, processingMs: 30, tokenBudget: 20000, maxRetries: 4 } }),
  entry({ type: "agent-orchestrator", label: "Agent orchestrator", family: "agent", track: "agentic", summary: "Schedules agent runs across tenants and workers.", fields: [...computeFields, "fairScheduling", "perTenantLimit", "scheduling"], defaults: { replicas: 2, capacityPerReplica: 50, processingMs: 15, scheduling: "fair", fairScheduling: true, perTenantLimit: 8 } }),
  entry({ type: "specialized-agent", label: "Specialized agent", family: "agent", track: "agentic", summary: "A narrower agent with a smaller tool surface.", fields: [...computeFields, "exposedTools", "tokenBudget"], defaults: { replicas: 2, capacityPerReplica: 15, exposedTools: 6, tokenBudget: 12000, processingMs: 20 } }),
  entry({ type: "model-router", label: "Model router", family: "agent", track: "agentic", summary: "Sends work to a primary or fallback model based on budget and availability.", fields: ["processingMs", "costPerOperation", "failureProbability"], defaults: { processingMs: 5, capacityPerReplica: 2000 } }),
  entry({ type: "tool-registry", label: "Tool registry", family: "agent", track: "agentic", summary: "Catalog of callable tools. Exposing every tool inflates context.", fields: ["exposedTools", "toolSchemaTokens", "capacityPerReplica"], defaults: { exposedTools: 40, toolSchemaTokens: 180, capacityPerReplica: 5000, processingMs: 4 } }),
  entry({ type: "semantic-retrieval", label: "Semantic capability retrieval", family: "agent", track: "agentic", summary: "Selects a relevant subset of tools before the model call.", fields: ["exposedTools", "retrievalRelevance", "semanticDiscovery", "permissionFilter", "processingMs"], defaults: { exposedTools: 8, retrievalRelevance: 0.82, semanticDiscovery: true, permissionFilter: true, processingMs: 25, capacityPerReplica: 400 } }),
  entry({ type: "mcp-server", label: "MCP server", family: "agent", track: "agentic", summary: "Hosts tools behind a protocol boundary.", fields: computeFields, defaults: { capacityPerReplica: 300, processingMs: 35 } }),
  entry({ type: "rag-retriever", label: "RAG retriever", family: "agent", track: "agentic", summary: "Fetches context chunks. Relevance is a labeled simulation assumption.", fields: ["capacityPerReplica", "processingMs", "retrievalRelevance", "cacheHitRate"], defaults: { capacityPerReplica: 250, processingMs: 45, retrievalRelevance: 0.75 } }),
  entry({ type: "embedding-model", label: "Embedding model", family: "agent", track: "agentic", summary: "Turns text into vectors. Throughput and cost are separate from chat models.", fields: ["capacityPerReplica", "processingMs", "tokenThroughput", "costPerOperation"], defaults: { capacityPerReplica: 400, processingMs: 40, tokenThroughput: 20000, costPerOperation: 0.0002 } }),
  entry({ type: "vector-db", label: "Vector database", family: "data", track: "agentic", summary: "Nearest-neighbor lookup for retrieval.", fields: dataFields, defaults: { readCapacity: 1500, writeCapacity: 200, processingMs: 20 } }),
  entry({ type: "context-manager", label: "Context window manager", family: "agent", track: "agentic", summary: "Packs instructions, history, tools, and retrieval into the model window.", fields: ["contextCapacity", "processingMs"], defaults: { contextCapacity: 128000, processingMs: 8, capacityPerReplica: 2000 } }),
  entry({ type: "memory-store", label: "Memory store", family: "data", track: "agentic", summary: "Stores longer-lived agent memory with tenant scope.", fields: [...dataFields, "cacheTtlSec"], defaults: { readCapacity: 2000, writeCapacity: 500, cacheTtlSec: 0, processingMs: 10 } }),
  entry({ type: "workflow-engine", label: "Workflow engine", family: "agent", track: "agentic", summary: "Durable state machine for long-running agent work.", fields: [...computeFields, "checkpointEnabled", "maxRetries"], defaults: { capacityPerReplica: 80, processingMs: 12, checkpointEnabled: true, maxRetries: 5, retryPolicy: "bounded" } }),
  entry({ type: "checkpoint-store", label: "Checkpoint store", family: "data", track: "agentic", summary: "Persists workflow progress so a crashed worker can resume.", fields: [...dataFields, "checkpointEnabled"], defaults: { writeCapacity: 1000, readCapacity: 2000, checkpointEnabled: true, processingMs: 8 } }),
  entry({ type: "approval-gate", label: "Human approval gate", family: "safety", track: "agentic", summary: "Blocks privileged actions until a human approves the exact parameters.", fields: ["bindsApprovalToArgs", "approvalTtlSec", "processingMs", "capacityPerReplica"], defaults: { bindsApprovalToArgs: true, approvalTtlSec: 900, processingMs: 50, capacityPerReplica: 100 } }),
  entry({ type: "rbac-service", label: "RBAC / authorization", family: "safety", track: "agentic", summary: "Separates knowing a tool from being allowed to run it.", fields: ["permissionFilter", "capacityPerReplica", "processingMs"], defaults: { permissionFilter: true, capacityPerReplica: 3000, processingMs: 6 } }),
  entry({ type: "tool-execution", label: "Tool execution service", family: "agent", track: "agentic", summary: "Runs authorized tools and records outcomes.", fields: [...computeFields, "idempotencyEnabled"], defaults: { replicas: 3, capacityPerReplica: 40, processingMs: 80 } }),
  entry({ type: "idempotency-store", label: "Idempotency store", family: "safety", track: "shared", summary: "Remembers completed side effects so retries do not repeat them.", fields: ["idempotencyEnabled", "writeCapacity", "readCapacity", "cacheTtlSec"], defaults: { idempotencyEnabled: true, writeCapacity: 2000, readCapacity: 4000, cacheTtlSec: 86400, processingMs: 4 } }),
  entry({ type: "evaluation-engine", label: "Evaluation engine", family: "safety", track: "agentic", summary: "Scores outputs. A verifier can be wrong; rates are simulation assumptions.", fields: ["falsePositiveRate", "falseNegativeRate", "processingMs", "capacityPerReplica"], defaults: { processingMs: 60, capacityPerReplica: 80 } }),
  entry({ type: "llm-judge", label: "LLM-as-judge", family: "safety", track: "agentic", summary: "Qualitative checker. Adds latency and cost, and is not infallible.", fields: ["falsePositiveRate", "falseNegativeRate", "processingMs", "costPerOperation", "requestsPerMinute"], defaults: { processingMs: 700, costPerOperation: 0.004, requestsPerMinute: 300, falseNegativeRate: 0.12 } }),
  entry({ type: "deterministic-validator", label: "Deterministic validator", family: "safety", track: "agentic", summary: "Checks schema and business rules without model judgment.", fields: ["processingMs", "capacityPerReplica", "falseNegativeRate"], defaults: { processingMs: 8, capacityPerReplica: 2000, falseNegativeRate: 0.01, falsePositiveRate: 0.02 } }),
  entry({ type: "guardrail", label: "Guardrail service", family: "safety", track: "agentic", summary: "Blocks unsafe inputs or outputs before side effects.", fields: ["processingMs", "capacityPerReplica", "falseNegativeRate"], defaults: { processingMs: 12, capacityPerReplica: 1500, falseNegativeRate: 0.04 } }),
  entry({ type: "token-budget", label: "Token budget controller", family: "safety", track: "agentic", summary: "Stops runs that would exceed tenant or workflow token budgets.", fields: ["tokenBudget", "tokensPerMinute", "processingMs"], defaults: { tokenBudget: 50000, tokensPerMinute: 200000, processingMs: 2, capacityPerReplica: 5000 } }),
  entry({ type: "trace-collector", label: "Agent trace collector", family: "control", track: "agentic", summary: "Records spans for diagnosis. Adds a small write load.", fields: ["capacityPerReplica", "processingMs", "costPerOperation"], defaults: { capacityPerReplica: 8000, processingMs: 3 } }),
  entry({ type: "prompt-injection-detector", label: "Prompt injection detection", family: "safety", track: "agentic", summary: "Flags untrusted retrieved text. Detection is imperfect in this model.", fields: ["falsePositiveRate", "falseNegativeRate", "processingMs"], defaults: { processingMs: 15, capacityPerReplica: 800, falseNegativeRate: 0.15 } }),
  entry({ type: "dead-letter-queue", label: "Dead-letter queue", family: "messaging", track: "shared", summary: "Holds work that exhausted retries so it can be inspected.", fields: ["queueDepthLimit", "capacityPerReplica"], defaults: { queueDepthLimit: 100000, capacityPerReplica: 5000, processingMs: 2 } }),
  entry({ type: "artifact-registry", label: "Artifact registry", family: "data", track: "agentic", summary: "Versions generated assets and model artifacts.", fields: dataFields, defaults: { readCapacity: 2000, writeCapacity: 400, processingMs: 16 } }),
  entry({ type: "browser-client", label: "Browser client", family: "ingress", track: "frontend", summary: "Receives user input and server events.", fields: ["capacityPerReplica"], defaults: { capacityPerReplica: 100000, processingMs: 1 } }),
  entry({ type: "react-app", label: "React application", family: "frontend", track: "frontend", summary: "Owns the render and commit loop on the main thread.", fields: ["maxRenderHz", "mountedComponents", "processingMs"], defaults: { maxRenderHz: 60, mountedComponents: 400, processingMs: 4 } }),
  entry({ type: "component-subtree", label: "Component subtree", family: "frontend", track: "frontend", summary: "A slice of UI that re-renders when its inputs change.", fields: ["mountedComponents", "subscribersPerEvent", "processingMs"], defaults: { mountedComponents: 80, subscribersPerEvent: 80, processingMs: 2 } }),
  entry({ type: "global-store", label: "Global state store", family: "frontend", track: "frontend", summary: "One object update can notify a large subscriber set.", fields: ["subscriptionMode", "subscribersPerEvent", "batchEvents"], defaults: { subscriptionMode: "global", subscribersPerEvent: 800, processingMs: 1 } }),
  entry({ type: "selector-store", label: "Selector-based store", family: "frontend", track: "frontend", summary: "Notifies only components that selected the changed slice.", fields: ["subscriptionMode", "subscribersPerEvent", "batchEvents"], defaults: { subscriptionMode: "selector", subscribersPerEvent: 4, processingMs: 1 } }),
  entry({ type: "server-state-cache", label: "Server-state cache", family: "frontend", track: "frontend", summary: "Caches remote reads in the browser and deduplicates in-flight requests.", fields: ["cacheHitRate", "cacheTtlSec", "requestCoalescing"], defaults: { cacheHitRate: 0.7, cacheTtlSec: 20, requestCoalescing: true, processingMs: 2 } }),
  entry({ type: "virtualized-list", label: "Virtualized list", family: "frontend", track: "frontend", summary: "Mounts only visible rows instead of the full collection.", fields: ["virtualized", "mountedComponents"], defaults: { virtualized: true, mountedComponents: 24, processingMs: 2 } }),
  entry({ type: "web-worker", label: "Web Worker", family: "frontend", track: "frontend", summary: "Moves expensive computation off the main thread.", fields: ["offloadToWorker", "capacityPerReplica", "processingMs"], defaults: { offloadToWorker: true, capacityPerReplica: 2000, processingMs: 8 } }),
  entry({ type: "service-worker", label: "Service Worker", family: "frontend", track: "frontend", summary: "Intercepts network requests and supports offline responses.", fields: ["cacheHitRate", "cacheTtlSec"], defaults: { cacheHitRate: 0.6, cacheTtlSec: 300, processingMs: 3 } }),
  entry({ type: "indexeddb", label: "IndexedDB", family: "frontend", track: "frontend", summary: "Local persistence for refresh and offline recovery.", fields: ["readCapacity", "writeCapacity", "processingMs"], defaults: { readCapacity: 2000, writeCapacity: 800, processingMs: 6 } }),
  entry({ type: "stream-consumer", label: "Streaming event consumer", family: "frontend", track: "frontend", summary: "Reads server events into the client pipeline.", fields: ["capacityPerReplica", "maxRenderHz", "processingMs"], defaults: { capacityPerReplica: 8000, processingMs: 1 } }),
  entry({ type: "event-buffer", label: "Event buffer", family: "frontend", track: "frontend", summary: "Coalesces high-frequency events before they touch React state.", fields: ["batchEvents", "queueDepthLimit", "maxRenderHz"], defaults: { batchEvents: true, queueDepthLimit: 5000, maxRenderHz: 10, processingMs: 1 } }),
  entry({ type: "render-scheduler", label: "Render scheduler", family: "frontend", track: "frontend", summary: "Aligns commits with animation frames and caps render frequency.", fields: ["maxRenderHz", "batchEvents"], defaults: { maxRenderHz: 30, batchEvents: true, processingMs: 1 } }),
  entry({ type: "collaborative-editor", label: "Collaborative editor", family: "frontend", track: "frontend", summary: "Applies concurrent edits and reconciles remote operations.", fields: ["processingMs", "subscribersPerEvent", "mountedComponents"], defaults: { processingMs: 6, subscribersPerEvent: 12, mountedComponents: 40 } }),
  entry({ type: "offline-sync", label: "Offline synchronization manager", family: "frontend", track: "frontend", summary: "Queues local mutations and replays them after reconnect.", fields: ["retryPolicy", "maxRetries", "idempotencyEnabled"], defaults: { retryPolicy: "bounded", maxRetries: 5, idempotencyEnabled: true, processingMs: 8 } }),
  entry({ type: "optimistic-updates", label: "Optimistic update manager", family: "frontend", track: "frontend", summary: "Applies local changes before the server confirms, then reconciles.", fields: ["processingMs", "idempotencyEnabled"], defaults: { processingMs: 2, idempotencyEnabled: true } }),
];

const BY_TYPE = new Map(CATALOG.map((item) => [item.type, item]));

export function catalogEntry(type: ComponentType): CatalogEntry {
  const found = BY_TYPE.get(type);
  if (!found) throw new Error(`Unknown component type: ${type}`);
  return found;
}

export function defaultConfig(type: ComponentType): ComponentConfig {
  return mergeConfig(catalogEntry(type).defaults);
}

export function isComponentType(value: string): value is ComponentType {
  return BY_TYPE.has(value as ComponentType);
}
