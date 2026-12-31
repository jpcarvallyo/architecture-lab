import { describe, expect, it } from "vitest";
import { buildGraph, simulate } from "./test-graph";

describe("simulation engine", () => {
  it("saturates when incoming load exceeds capacity", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { replicas: 1, capacityPerReplica: 50, maxConcurrency: 50, processingMs: 20 } },
      ],
      [["client", "api"]],
    );
    const result = simulate(architecture, { workload: { arrivalRps: 400, durationSec: 10 } });
    const api = result.nodes.find((node) => node.label === "api");
    expect(api?.health === "saturated" || (api?.queueDepth ?? 0) > 10 || result.p95Ms > 200).toBe(true);
    expect(result.queueDepthPeak).toBeGreaterThan(0);
  });

  it("increases modeled capacity when healthy replicas are added", () => {
    const small = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { replicas: 1, capacityPerReplica: 40, maxConcurrency: 40, processingMs: 25 } },
      ],
      [["client", "api"]],
    );
    const large = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { replicas: 4, capacityPerReplica: 40, maxConcurrency: 160, processingMs: 25 } },
      ],
      [["client", "api"]],
    );
    const load = { arrivalRps: 120, durationSec: 10 };
    const before = simulate(small, { workload: load, seed: 11 });
    const after = simulate(large, { workload: load, seed: 11 });
    expect(after.throughput).toBeGreaterThan(before.throughput);
    expect(after.p95Ms).toBeLessThan(before.p95Ms);
  });

  it("reduces downstream read demand when a cache is added", () => {
    const direct = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { replicas: 2, capacityPerReplica: 2000, maxConcurrency: 4000 } },
        { key: "db", type: "postgres", config: { readCapacity: 5000, writeCapacity: 2000, connectionPool: 400 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
      ],
    );
    const cached = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { replicas: 2, capacityPerReplica: 2000, maxConcurrency: 4000 } },
        { key: "cache", type: "redis-cache", config: { cacheHitRate: 0.85, cacheTtlSec: 60 } },
        { key: "db", type: "postgres", config: { readCapacity: 5000, writeCapacity: 2000, connectionPool: 400 } },
      ],
      [
        ["client", "api"],
        ["api", "cache"],
        ["cache", "db"],
      ],
    );
    const load = { arrivalRps: 800, readRatio: 0.9, writeRatio: 0.1, durationSec: 10 };
    const withoutCache = simulate(direct, { workload: load });
    const withCache = simulate(cached, { workload: load });
    expect(withCache.databaseDemand).toBeLessThan(withoutCache.databaseDemand);
  });

  it("lets cache expiration reduce freshness", () => {
    const shortTtl = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000 } },
        { key: "cache", type: "redis-cache", config: { cacheHitRate: 0.9, cacheTtlSec: 5 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 1000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "cache"],
        ["cache", "db"],
      ],
    );
    const longTtl = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000 } },
        { key: "cache", type: "redis-cache", config: { cacheHitRate: 0.9, cacheTtlSec: 120 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 1000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "cache"],
        ["cache", "db"],
      ],
    );
    const load = { arrivalRps: 300, readRatio: 1, writeRatio: 0, durationSec: 10 };
    expect(simulate(shortTtl, { workload: load }).staleReadRate).toBeGreaterThan(simulate(longTtl, { workload: load }).staleReadRate);
  });

  it("causes downtime when the primary fails and no standby exists", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000 } },
        { key: "db", type: "postgres", config: { readCapacity: 2000, writeCapacity: 1000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
      ],
    );
    const result = simulate(architecture, { fault: { kind: "primary-failure", atSec: 3 }, workload: { durationSec: 12, arrivalRps: 200 } });
    const db = result.nodes.find((node) => node.label === "db");
    expect(db?.health).toBe("unavailable");
    expect(result.errorRate).toBeGreaterThan(0.2);
  });

  it("fails over when a standby is configured", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000 } },
        { key: "db", type: "postgres", config: { readCapacity: 2000, writeCapacity: 1000, connectionPool: 200 } },
        { key: "standby", type: "db-standby", config: { failoverSec: 2 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
        ["db", "standby"],
      ],
    );
    const result = simulate(architecture, {
      fault: { kind: "primary-failure", atSec: 2 },
      workload: { durationSec: 12, arrivalRps: 150 },
    });
    expect(result.recoverySec).toBeGreaterThan(0);
    expect(result.recoverySec).toBeLessThanOrEqual(3);
    const db = result.nodes.find((node) => node.label === "db");
    expect(db?.health).not.toBe("unavailable");
  });

  it("grows an unbounded queue and rejects when the queue is bounded", () => {
    const unbounded = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "queue", type: "message-queue", config: { queueDepthLimit: 0, admissionControl: false, capacityPerReplica: 5000 } },
        { key: "worker", type: "worker", config: { replicas: 1, capacityPerReplica: 20, maxConcurrency: 20 } },
      ],
      [
        ["client", "queue", "async"],
        ["queue", "worker", "async"],
      ],
    );
    const bounded = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "queue", type: "message-queue", config: { queueDepthLimit: 30, admissionControl: true, capacityPerReplica: 5000 } },
        { key: "worker", type: "worker", config: { replicas: 1, capacityPerReplica: 20, maxConcurrency: 20 } },
      ],
      [
        ["client", "queue", "async"],
        ["queue", "worker", "async"],
      ],
    );
    const load = { arrivalRps: 200, durationSec: 10 };
    const grown = simulate(unbounded, { workload: load });
    const rejected = simulate(bounded, { workload: load });
    expect(grown.queueDepthPeak).toBeGreaterThan(rejected.queueDepthPeak);
    expect(rejected.errorRate).toBeGreaterThan(0);
  });

  it("does not duplicate a side effect when idempotency is present", () => {
    const unsafe = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness", config: { replicas: 2, capacityPerReplica: 20 } },
        { key: "llm", type: "llm-provider" },
        { key: "tools", type: "tool-execution" },
      ],
      [
        ["client", "agent"],
        ["agent", "llm"],
        ["agent", "tools"],
      ],
    );
    const safe = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness", config: { replicas: 2, capacityPerReplica: 20 } },
        { key: "llm", type: "llm-provider" },
        { key: "tools", type: "tool-execution", config: { idempotencyEnabled: true } },
        { key: "idem", type: "idempotency-store" },
      ],
      [
        ["client", "agent"],
        ["agent", "llm"],
        ["agent", "tools"],
        ["tools", "idem"],
      ],
    );
    const fault = { kind: "duplicate-side-effect" as const, atSec: 3 };
    expect(simulate(unsafe, { track: "agentic", fault, workload: { agentRunsPerSec: 4, arrivalRps: 4 } }).duplicateSideEffects).toBeGreaterThan(0);
    expect(simulate(safe, { track: "agentic", fault, workload: { agentRunsPerSec: 4, arrivalRps: 4 } }).duplicateSideEffects).toBe(0);
  });

  it("redelivers unfinished work when a worker lease exists", () => {
    const leased = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "queue", type: "message-queue", config: { visibilityTimeoutSec: 15 } },
        { key: "worker", type: "worker", config: { replicas: 2, capacityPerReplica: 100 } },
      ],
      [
        ["client", "queue", "async"],
        ["queue", "worker", "async"],
      ],
    );
    const unleased = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "worker", type: "worker", config: { replicas: 2, capacityPerReplica: 100 } },
      ],
      [["client", "worker"]],
    );
    const fault = { kind: "worker-failure" as const, atSec: 3 };
    expect(simulate(leased, { fault }).redeliveredWork).toBe(1);
    expect(simulate(unleased, { fault }).dataLoss).toBeGreaterThan(simulate(leased, { fault }).dataLoss);
  });

  it("keeps a light tenant completing work under fair scheduling", () => {
    const unfair = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "worker", type: "worker", config: { scheduling: "fifo", fairScheduling: false, perTenantLimit: 0, capacityPerReplica: 40 } },
      ],
      [["client", "worker"]],
    );
    const fair = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "orch", type: "agent-orchestrator", config: { fairScheduling: true, scheduling: "fair", perTenantLimit: 4 } },
        { key: "worker", type: "worker", config: { scheduling: "fair", fairScheduling: true, perTenantLimit: 4, capacityPerReplica: 40 } },
      ],
      [
        ["client", "orch"],
        ["orch", "worker"],
      ],
    );
    const options = {
      fault: { kind: "tenant-starvation" as const, atSec: 2 },
      workload: { heavyTenantShare: 0.9, tenants: 8, arrivalRps: 80 },
    };
    expect(simulate(fair, options).lightTenantCompletion).toBeGreaterThan(simulate(unfair, options).lightTenantCompletion);
  });

  it("blocks unauthorized tools and requires reauthorization when approved arguments change", () => {
    const open = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness" },
        { key: "llm", type: "llm-provider" },
        { key: "tools", type: "tool-execution" },
      ],
      [
        ["client", "agent"],
        ["agent", "llm"],
        ["agent", "tools"],
      ],
    );
    const guarded = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness" },
        { key: "llm", type: "llm-provider" },
        { key: "rbac", type: "rbac-service" },
        { key: "gate", type: "approval-gate", config: { bindsApprovalToArgs: true } },
        { key: "tools", type: "tool-execution" },
      ],
      [
        ["client", "agent"],
        ["agent", "llm"],
        ["agent", "rbac"],
        ["rbac", "gate"],
        ["gate", "tools"],
      ],
    );
    const looseApproval = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness" },
        { key: "llm", type: "llm-provider" },
        { key: "rbac", type: "rbac-service" },
        { key: "gate", type: "approval-gate", config: { bindsApprovalToArgs: false } },
        { key: "tools", type: "tool-execution" },
      ],
      [
        ["client", "agent"],
        ["agent", "llm"],
        ["agent", "rbac"],
        ["rbac", "gate"],
        ["gate", "tools"],
      ],
    );
    const fault = { kind: "unauthorized-tool" as const, atSec: 2 };
    const load = { agentRunsPerSec: 5, arrivalRps: 5 };
    expect(simulate(open, { track: "agentic", fault, workload: load }).unauthorizedExecutions).toBeGreaterThan(0);
    expect(simulate(guarded, { track: "agentic", fault, workload: load }).unauthorizedExecutions).toBe(0);
    expect(simulate(looseApproval, { track: "agentic", fault, workload: load }).unauthorizedExecutions).toBeGreaterThan(0);
  });

  it("detects context overflow and enforces token budgets", () => {
    const overflowing = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness", config: { tokenBudget: 1000 } },
        { key: "registry", type: "tool-registry", config: { exposedTools: 400, toolSchemaTokens: 200 } },
        { key: "context", type: "context-manager", config: { contextCapacity: 8000 } },
        { key: "llm", type: "llm-provider", config: { contextCapacity: 8000 } },
        { key: "budget", type: "token-budget", config: { tokenBudget: 500 } },
      ],
      [
        ["client", "agent"],
        ["agent", "registry"],
        ["registry", "context"],
        ["context", "llm"],
        ["agent", "budget"],
      ],
    );
    const fitting = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness", config: { tokenBudget: 500000 } },
        { key: "semantic", type: "semantic-retrieval", config: { exposedTools: 6, semanticDiscovery: true } },
        { key: "context", type: "context-manager", config: { contextCapacity: 128000 } },
        { key: "llm", type: "llm-provider", config: { contextCapacity: 128000, requestsPerMinute: 6000 } },
        { key: "budget", type: "token-budget", config: { tokenBudget: 500000 } },
      ],
      [
        ["client", "agent"],
        ["agent", "semantic"],
        ["semantic", "context"],
        ["context", "llm"],
        ["agent", "budget"],
      ],
    );
    const load = { agentRunsPerSec: 3, arrivalRps: 3, tokensPerRun: 2000, durationSec: 10 };
    const bad = simulate(overflowing, { track: "agentic", workload: load });
    const good = simulate(fitting, { track: "agentic", workload: load });
    expect(bad.contextOverflows).toBeGreaterThan(0);
    expect(bad.errorRate).toBeGreaterThan(good.errorRate);
    expect(good.contextOverflows).toBe(0);
  });

  it("reduces modeled rendering with fine-grained subscriptions", () => {
    const coarse = buildGraph(
      [
        { key: "browser", type: "browser-client" },
        { key: "app", type: "react-app", config: { mountedComponents: 800 } },
        { key: "store", type: "global-store", config: { subscribersPerEvent: 800, subscriptionMode: "global" } },
      ],
      [
        ["browser", "app"],
        ["app", "store"],
      ],
    );
    const fine = buildGraph(
      [
        { key: "browser", type: "browser-client" },
        { key: "app", type: "react-app", config: { mountedComponents: 800 } },
        { key: "store", type: "selector-store", config: { subscribersPerEvent: 3, subscriptionMode: "selector" } },
        { key: "list", type: "virtualized-list", config: { virtualized: true, mountedComponents: 20 } },
        { key: "buffer", type: "event-buffer", config: { batchEvents: true, maxRenderHz: 10 } },
      ],
      [
        ["browser", "app"],
        ["app", "store"],
        ["store", "list"],
        ["app", "buffer"],
      ],
    );
    const load = { eventsPerSec: 5000, durationSec: 8 };
    const wide = simulate(coarse, { track: "frontend", workload: load, fault: { kind: "event-flood", atSec: 1 } });
    const narrow = simulate(fine, { track: "frontend", workload: load, fault: { kind: "event-flood", atSec: 1 } });
    expect(narrow.renderUnits).toBeLessThan(wide.renderUnits);
    expect(narrow.mainThreadUtilization).toBeLessThan(wide.mainThreadUtilization);
  });

  it("returns identical results for identical inputs and seeds", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { replicas: 2, capacityPerReplica: 300 } },
        { key: "db", type: "postgres" },
      ],
      [
        ["client", "api"],
        ["api", "db"],
      ],
    );
    const first = simulate(architecture, { seed: 99, workload: { arrivalRps: 180 } });
    const second = simulate(architecture, { seed: 99, workload: { arrivalRps: 180 } });
    expect(second.throughput).toBe(first.throughput);
    expect(second.p95Ms).toBe(first.p95Ms);
    expect(second.errorRate).toBe(first.errorRate);
    expect(second.timeline).toEqual(first.timeline);
  });
});
