import { buildGraph } from "../test-graph";
import type { Architecture } from "../../domain/types";

export function documentProcessingFixture(): Architecture {
  return buildGraph(
    [
      { key: "client", type: "client" },
      { key: "gateway", type: "api-gateway", config: { capacityPerReplica: 4000, maxConcurrency: 4000, processingMs: 8 } },
      { key: "queue", type: "message-queue", config: { capacityPerReplica: 10000, visibilityTimeoutSec: 30, maxRetries: 3 } },
      { key: "worker", type: "worker", config: { replicas: 2, capacityPerReplica: 250, maxConcurrency: 250, processingMs: 40 } },
      { key: "db", type: "postgres", config: { readCapacity: 3000, writeCapacity: 800, connectionPool: 100 } },
      { key: "standby", type: "db-standby", config: { failoverSec: 8 } },
    ],
    [
      ["client", "gateway", "sync"],
      ["gateway", "queue", "async"],
      ["queue", "worker", "async"],
      ["worker", "db", "sync"],
      ["db", "standby", "sync"],
    ],
  );
}

export function campaignFixture(tenantScope = "tenant-north"): Architecture {
  const architecture = buildGraph(
    [
      { key: "client", type: "client" },
      { key: "orch", type: "agent-orchestrator" },
      { key: "harness", type: "agent-harness" },
      { key: "rag", type: "rag-retriever" },
      { key: "vector", type: "vector-db" },
      { key: "context", type: "context-manager" },
      { key: "llm", type: "llm-provider", config: { requestsPerMinute: 6000, maxConcurrency: 80 } },
      { key: "validator", type: "deterministic-validator" },
      { key: "queue", type: "message-queue", config: { visibilityTimeoutSec: 30, maxRetries: 3 } },
      { key: "workflow", type: "workflow-engine", config: { maxRetries: 5, checkpointEnabled: true } },
      { key: "approval", type: "approval-gate", config: { bindsApprovalToArgs: true } },
      { key: "rbac", type: "rbac-service", config: { permissionFilter: true } },
      { key: "tools", type: "tool-execution" },
      { key: "idem", type: "idempotency-store" },
      { key: "checkpoint", type: "checkpoint-store" },
    ],
    [
      ["client", "orch"],
      ["orch", "harness"],
      ["harness", "rag"],
      ["rag", "vector"],
      ["harness", "context"],
      ["context", "llm"],
      ["harness", "validator"],
      ["harness", "queue", "async"],
      ["queue", "workflow", "async"],
      ["workflow", "approval"],
      ["approval", "rbac"],
      ["rbac", "tools"],
      ["tools", "idem"],
      ["workflow", "checkpoint"],
    ],
  );
  const rbac = architecture.nodes.find((node) => node.type === "rbac-service");
  if (rbac) rbac.tenantScope = tenantScope;
  return architecture;
}

export function agentMonitorFixture(): Architecture {
  return buildGraph(
    [
      { key: "browser", type: "browser-client" },
      { key: "consumer", type: "stream-consumer" },
      { key: "buffer", type: "event-buffer", config: { batchEvents: true, maxRenderHz: 10 } },
      { key: "app", type: "react-app", config: { mountedComponents: 400 } },
      { key: "selector", type: "selector-store", config: { subscribersPerEvent: 4 } },
      { key: "list", type: "virtualized-list", config: { virtualized: true, mountedComponents: 24 } },
      { key: "scheduler", type: "render-scheduler", config: { batchEvents: true, maxRenderHz: 30 } },
    ],
    [
      ["browser", "consumer"],
      ["consumer", "buffer"],
      ["buffer", "app"],
      ["app", "selector"],
      ["app", "list"],
      ["app", "scheduler"],
    ],
  );
}
