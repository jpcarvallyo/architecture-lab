import { describe, expect, it } from "vitest";
import { evaluateScenarioTest } from "../../grading/evaluate";
import { SCENARIOS } from "../../scenarios/catalog";
import { buildGraph, workload } from "../test-graph";
import { compileArchitecture } from "./compile";
import { proportionalGrants } from "./capacity";
import { runGraphSimulation } from "./engine";
import { agentMonitorFixture, campaignFixture, documentProcessingFixture } from "./fixtures";
import { graphSimulationIdentity, LEGACY_ENGINE_VERSION, resultCanGradeEngine } from "./identity";
import { ENGINE_VERSION } from "./types";
import type { Architecture } from "../../domain/types";
import type { FaultInjection } from "../types";

const noFault: FaultInjection = { kind: "none", atSec: 4 };

function run(architecture: Architecture, track: "distributed" | "agentic" | "frontend", partial: Partial<ReturnType<typeof workload>> = {}) {
  return runGraphSimulation({
    architecture,
    workload: workload(partial),
    fault: noFault,
    seed: 7,
    track,
  });
}

function semantic(result: NonNullable<ReturnType<typeof runGraphSimulation>["result"]>) {
  return {
    throughput: result.throughput,
    p95Ms: result.p95Ms,
    errorRate: result.errorRate,
    droppedFrames: result.droppedFrames,
    mainThreadUtilization: result.mainThreadUtilization,
    unauthorizedExecutions: result.unauthorizedExecutions,
    databaseDemand: result.databaseDemand,
  };
}

function remapIds(architecture: Architecture): Architecture {
  const nodeIds = new Map(architecture.nodes.map((node, index) => [node.id, `node-${architecture.nodes.length - index}`]));
  const edgeIds = new Map(architecture.edges.map((edge, index) => [edge.id, `edge-${architecture.edges.length - index}`]));
  return {
    ...architecture,
    nodes: [...architecture.nodes].reverse().map((node) => ({ ...node, id: nodeIds.get(node.id) ?? node.id })),
    edges: [...architecture.edges].reverse().map((edge) => ({
      ...edge,
      id: edgeIds.get(edge.id) ?? edge.id,
      source: nodeIds.get(edge.source) ?? edge.source,
      target: nodeIds.get(edge.target) ?? edge.target,
    })),
  };
}

function moveNodes(architecture: Architecture): Architecture {
  return {
    ...architecture,
    revision: architecture.revision + 3,
    nodes: architecture.nodes.map((node, index) => ({
      ...node,
      label: `${node.label}-moved`,
      position: { x: 800 - index * 40, y: 20 + index * 15 },
      groupId: null,
    })),
  };
}

describe("graph engine compiler", () => {
  it("compiles the three representative fixtures", () => {
    expect(compileArchitecture(documentProcessingFixture()).diagnostics).toEqual([]);
    expect(compileArchitecture(campaignFixture()).diagnostics).toEqual([]);
    expect(compileArchitecture(agentMonitorFixture()).diagnostics).toEqual([]);
  });

  it("rejects an ambiguous multi-successor route", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server" },
        { key: "db", type: "postgres" },
        { key: "search", type: "search-index" },
      ],
      [
        ["client", "api"],
        ["api", "db"],
        ["api", "search"],
      ],
    );
    const compiled = compileArchitecture(architecture);
    expect(compiled.graph).toBeNull();
    expect(compiled.diagnostics.some((item) => item.code === "AMBIGUOUS_ROUTE")).toBe(true);
  });

  it("does not invent a path when an edge endpoint is missing", () => {
    const architecture = documentProcessingFixture();
    architecture.edges.push({
      id: "orphan",
      source: "missing",
      target: architecture.nodes[0]?.id ?? "missing",
      kind: "sync",
      label: "",
      boundary: "none",
    });
    expect(compileArchitecture(architecture).diagnostics.some((item) => item.code === "ORPHAN_EDGE")).toBe(true);
  });
});

describe("graph engine runtime", () => {
  it("runs each representative fixture without falling back", () => {
    const document = run(documentProcessingFixture(), "distributed", { arrivalRps: 40, durationSec: 6 });
    const campaign = run(campaignFixture(), "agentic", { agentRunsPerSec: 2, durationSec: 6 });
    const frontend = run(agentMonitorFixture(), "frontend", { eventsPerSec: 40, durationSec: 6 });
    expect(document.diagnostics).toEqual([]);
    expect(campaign.diagnostics).toEqual([]);
    expect(frontend.diagnostics).toEqual([]);
    expect(document.result).not.toBeNull();
    expect(campaign.result).not.toBeNull();
    expect(frontend.result).not.toBeNull();
    expect(document.engineVersion).toBe(ENGINE_VERSION);
  });

  it("keeps semantic metrics stable across coordinates, labels, insertion order, and id bijection", () => {
    const architecture = documentProcessingFixture();
    const baseline = run(architecture, "distributed", { arrivalRps: 30, durationSec: 6 }).result;
    const moved = run(moveNodes(architecture), "distributed", { arrivalRps: 30, durationSec: 6 }).result;
    const remapped = run(remapIds(architecture), "distributed", { arrivalRps: 30, durationSec: 6 }).result;
    expect(baseline).not.toBeNull();
    expect(moved && baseline ? semantic(moved) : null).toEqual(baseline ? semantic(baseline) : null);
    expect(remapped && baseline ? semantic(remapped) : null).toEqual(baseline ? semantic(baseline) : null);

    const campaign = campaignFixture();
    const campaignBase = run(campaign, "agentic", { agentRunsPerSec: 2, durationSec: 6 }).result;
    const campaignMoved = run(moveNodes(campaign), "agentic", { agentRunsPerSec: 2, durationSec: 6 }).result;
    expect(campaignMoved && campaignBase ? semantic(campaignMoved) : null).toEqual(campaignBase ? semantic(campaignBase) : null);

    const frontend = agentMonitorFixture();
    const frontendBase = run(frontend, "frontend", { eventsPerSec: 40, durationSec: 6 }).result;
    const frontendMoved = run(moveNodes(frontend), "frontend", { eventsPerSec: 40, durationSec: 6 }).result;
    expect(frontendMoved && frontendBase ? semantic(frontendMoved) : null).toEqual(frontendBase ? semantic(frontendBase) : null);
  });

  it("retries a failed attempt without counting it as new ingress", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000, failureProbability: 1, retryPolicy: "bounded", maxRetries: 1, processingMs: 5 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
      ],
    );
    const outcome = run(architecture, "distributed", { arrivalRps: 10, readRatio: 1, writeRatio: 0, durationSec: 5 });
    expect(outcome.conservation.ingress).toBeGreaterThan(0);
    expect(outcome.failedOriginal).toBeGreaterThan(0);
    expect(outcome.conservation.maxAbsError).toBeLessThanOrEqual(1e-6);
  });

  it("does not change database demand when an off-path cache is added", () => {
    const direct = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 1000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
      ],
    );
    const withSideCache = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 1000, connectionPool: 200 } },
        { key: "cache", type: "redis-cache" },
      ],
      [
        ["client", "api"],
        ["api", "db"],
      ],
    );
    const load = { arrivalRps: 30, readRatio: 1, writeRatio: 0, durationSec: 5 };
    expect(run(withSideCache, "distributed", load).result?.databaseDemand).toBe(run(direct, "distributed", load).result?.databaseDemand);
  });

  it("conserves parent traffic within epsilon", () => {
    const outcome = run(documentProcessingFixture(), "distributed", { arrivalRps: 25, durationSec: 6 });
    expect(outcome.conservation.maxAbsError).toBeLessThanOrEqual(1e-6);
    expect(outcome.conservation.childMaxAbsError).toBeLessThanOrEqual(1e-6);
  });

  it("allocates shared worker capacity proportionally", () => {
    expect(proportionalGrants([60, 40], 50)).toEqual([30, 20]);
    const architecture = buildGraph(
      [
        { key: "client-a", type: "client" },
        { key: "client-b", type: "client" },
        { key: "queue-a", type: "message-queue", config: { queueDepthLimit: 0, admissionControl: false } },
        { key: "queue-b", type: "message-queue", config: { queueDepthLimit: 0, admissionControl: false } },
        { key: "worker", type: "worker", config: { replicas: 1, capacityPerReplica: 100, maxConcurrency: 100, processingMs: 10 } },
        { key: "db", type: "postgres", config: { readCapacity: 5000, writeCapacity: 5000, connectionPool: 400 } },
      ],
      [
        ["client-a", "queue-a", "sync"],
        ["client-b", "queue-b", "sync"],
        ["queue-a", "worker", "sync"],
        ["queue-b", "worker", "sync"],
        ["worker", "db", "sync"],
      ],
    );
    const outcome = run(architecture, "distributed", { arrivalRps: 200, readRatio: 1, writeRatio: 0, durationSec: 5 });
    const contended = outcome.grants.filter((grant) => grant.demand > 0);
    const sample = contended.find((grant) => contended.filter((item) => item.tick === grant.tick && item.microstep === grant.microstep && item.resourceId === grant.resourceId).length > 1);
    const first = sample
      ? contended.filter((grant) => grant.tick === sample.tick && grant.microstep === sample.microstep && grant.resourceId === sample.resourceId)
      : [];
    expect(first.length).toBeGreaterThan(0);
    const demand = first.reduce((sum, grant) => sum + grant.demand, 0);
    const granted = first.reduce((sum, grant) => sum + grant.grant, 0);
    expect(granted).toBeLessThanOrEqual(50 + 1e-6);
    if (demand > 50) {
      for (const grant of first) {
        expect(grant.grant).toBeCloseTo((50 * grant.demand) / demand, 6);
      }
    }
    const remapped = run(remapIds(architecture), "distributed", { arrivalRps: 200, readRatio: 1, writeRatio: 0, durationSec: 5 });
    expect(remapped.result?.throughput).toBe(outcome.result?.throughput);
  });

  it("completes a four-node synchronous chain within the first tick", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "gateway", type: "api-gateway", config: { capacityPerReplica: 5000, maxConcurrency: 5000 } },
        { key: "api", type: "app-server", config: { capacityPerReplica: 5000, maxConcurrency: 5000 } },
        { key: "db", type: "postgres", config: { readCapacity: 5000, writeCapacity: 5000, connectionPool: 400 } },
      ],
      [
        ["client", "gateway", "sync"],
        ["gateway", "api", "sync"],
        ["api", "db", "sync"],
      ],
    );
    const outcome = run(architecture, "distributed", { arrivalRps: 20, readRatio: 1, writeRatio: 0, durationSec: 5 });
    expect(outcome.result?.timeline[0]?.throughput ?? 0).toBeGreaterThan(0);
    expect(outcome.pendingOriginal).toBeLessThan(1e-6);
  });

  it("does not count async acceptance as job completion", () => {
    const outcome = run(documentProcessingFixture(), "distributed", { arrivalRps: 20, durationSec: 6 });
    expect(outcome.result?.timeline[0]?.throughput ?? 0).toBe(0);
    expect(outcome.acceptedOriginal).toBeGreaterThan(0);
    expect(outcome.completedOriginal).toBeGreaterThan(0);
  });

  it("keeps cohort latencies distinct when ages differ", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "queue", type: "message-queue", config: { admissionControl: false, queueDepthLimit: 0 } },
        { key: "worker", type: "worker", config: { replicas: 1, capacityPerReplica: 4, maxConcurrency: 4, processingMs: 20 } },
        { key: "db", type: "postgres", config: { readCapacity: 4, writeCapacity: 4, connectionPool: 20, processingMs: 30 } },
      ],
      [
        ["client", "queue", "async"],
        ["queue", "worker", "async"],
        ["worker", "db", "sync"],
      ],
    );
    const outcome = run(architecture, "distributed", { arrivalRps: 30, readRatio: 0, writeRatio: 1, durationSec: 6 });
    const latencies = new Set(outcome.cohortLatencies.map((sample) => sample.latencyMs.toFixed(3)));
    expect(outcome.completedOriginal).toBeGreaterThan(0);
    expect(latencies.size).toBeGreaterThan(1);
  });

  it("counts one pubsub publish once", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "bus", type: "pubsub" },
        { key: "a", type: "worker", config: { capacityPerReplica: 500, maxConcurrency: 500 } },
        { key: "b", type: "worker", config: { capacityPerReplica: 500, maxConcurrency: 500 } },
        { key: "c", type: "worker", config: { capacityPerReplica: 500, maxConcurrency: 500 } },
        { key: "db", type: "postgres", config: { readCapacity: 5000, writeCapacity: 5000, connectionPool: 400 } },
      ],
      [
        ["client", "bus", "sync"],
        ["bus", "a", "sync"],
        ["bus", "b", "sync"],
        ["bus", "c", "sync"],
        ["a", "db", "sync"],
        ["b", "db", "sync"],
        ["c", "db", "sync"],
      ],
    );
    const outcome = run(architecture, "distributed", { arrivalRps: 10, readRatio: 1, writeRatio: 0, durationSec: 5 });
    expect(outcome.result).not.toBeNull();
    expect(outcome.completedOriginal).toBeLessThanOrEqual(outcome.conservation.ingress + 1e-6);
    expect((outcome.result?.throughput ?? 0) * 5).toBeLessThanOrEqual(outcome.conservation.ingress + 1e-4);
  });

  it("does not let a bypassed rbac node clear unauthorized execution", () => {
    const bypass = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "harness", type: "agent-harness" },
        { key: "tools", type: "tool-execution" },
        { key: "rbac", type: "rbac-service" },
      ],
      [
        ["client", "harness"],
        ["harness", "tools"],
        ["harness", "rbac"],
      ],
    );
    const rbac = bypass.nodes.find((node) => node.type === "rbac-service");
    if (rbac) rbac.tenantScope = "tenant-north";
    const outcome = runGraphSimulation({
      architecture: bypass,
      workload: workload({ agentRunsPerSec: 4, durationSec: 6 }),
      fault: { kind: "unauthorized-tool", atSec: 1 },
      seed: 3,
      track: "agentic",
    });
    expect(outcome.diagnostics).toEqual([]);
    expect(outcome.result?.unauthorizedExecutions ?? 0).toBeGreaterThan(0);
  });

  it("rejects an unauthorized publish when rbac covers tool execution", () => {
    const outcome = runGraphSimulation({
      architecture: campaignFixture("tenant-north"),
      workload: workload({ agentRunsPerSec: 2, durationSec: 6 }),
      fault: { kind: "unauthorized-privileged", atSec: 1 },
      seed: 3,
      track: "agentic",
    });
    expect(outcome.result?.unauthorizedExecutions).toBe(0);
    const shared = runGraphSimulation({
      architecture: campaignFixture("shared"),
      workload: workload({ agentRunsPerSec: 2, durationSec: 6 }),
      fault: { kind: "unauthorized-privileged", atSec: 1 },
      seed: 3,
      track: "agentic",
    });
    expect(shared.result?.unauthorizedExecutions).toBe(1);
  });

  it("ignores a frontend list that is reachable but off the render path", () => {
    const bypass = buildGraph(
      [
        { key: "browser", type: "browser-client" },
        { key: "app", type: "react-app", config: { mountedComponents: 400 } },
        { key: "list", type: "virtualized-list", config: { virtualized: true, mountedComponents: 8 } },
      ],
      [
        ["browser", "app"],
        ["browser", "list"],
      ],
    );
    const inline = agentMonitorFixture();
    const bypassResult = run(bypass, "frontend", { eventsPerSec: 200, durationSec: 5 }).result;
    const bare = buildGraph(
      [
        { key: "browser", type: "browser-client" },
        { key: "app", type: "react-app", config: { mountedComponents: 400 } },
      ],
      [["browser", "app"]],
    );
    const bareResult = run(bare, "frontend", { eventsPerSec: 200, durationSec: 5 }).result;
    const inlineResult = run(inline, "frontend", { eventsPerSec: 200, durationSec: 5 }).result;
    expect(bypassResult?.droppedFrames).toBe(bareResult?.droppedFrames);
    expect(bypassResult?.mainThreadUtilization).toBe(bareResult?.mainThreadUtilization);
    expect(inlineResult?.mainThreadUtilization ?? 1).toBeLessThan(bareResult?.mainThreadUtilization ?? 0);
  });

  it("does not let a worker disconnected from the queue drain it", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "gateway", type: "api-gateway", config: { capacityPerReplica: 2000, maxConcurrency: 2000 } },
        { key: "load-balancer", type: "load-balancer" },
        { key: "queue", type: "message-queue" },
        { key: "worker-a", type: "worker", config: { replicas: 1, capacityPerReplica: 5, maxConcurrency: 5 } },
        { key: "worker-b", type: "worker", config: { replicas: 4, capacityPerReplica: 500, maxConcurrency: 500 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
      ],
      [
        ["client", "gateway"],
        ["gateway", "load-balancer"],
        ["load-balancer", "queue", "async"],
        ["queue", "worker-a", "async"],
        ["load-balancer", "worker-b"],
        ["worker-a", "db"],
        ["worker-b", "db"],
      ],
    );
    const outcome = run(architecture, "distributed", { arrivalRps: 40, durationSec: 6 });
    expect(outcome.diagnostics).toEqual([]);
    const queue = architecture.nodes.find((node) => node.label === "queue");
    const workerB = architecture.nodes.find((node) => node.label === "worker-b");
    expect(outcome.grants.some((grant) => grant.producerId === queue?.id && grant.resourceId === workerB?.id)).toBe(false);
  });

  it("reduces database reads only by the cache miss path", () => {
    const direct = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 1000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
      ],
    );
    const cached = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000 } },
        { key: "cache", type: "redis-cache", config: { cacheHitRate: 0.8, cacheTtlSec: 60 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 1000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "cache"],
        ["api", "db"],
        ["cache", "db"],
      ],
    );
    const load = { arrivalRps: 40, readRatio: 1, writeRatio: 0, durationSec: 6 };
    const withoutCache = run(direct, "distributed", load).result;
    const withCache = run(cached, "distributed", load).result;
    expect(withCache?.databaseDemand ?? 0).toBeLessThan(withoutCache?.databaseDemand ?? 0);
  });
});

describe("graph engine identity", () => {
  const scenario = { id: "document-processing", track: "distributed" as const };
  const test = {
    id: "peak",
    visibility: "public" as const,
    workload: {},
    fault: noFault,
    checks: [
      { metric: "throughput" as const, op: "gte" as const, value: 10, requirementId: "r1", label: "throughput" },
      { metric: "errorRate" as const, op: "lte" as const, value: 0.05, requirementId: "r2", label: "errors" },
    ],
    architectureChecks: [{ id: "arch-1", label: "queue", requirementId: "r1", anyOfTypes: ["message-queue"] }],
  };

  it("ignores coordinates and metric labels, and changes when a threshold changes", () => {
    const architecture = documentProcessingFixture();
    const base = graphSimulationIdentity({
      architecture,
      scenario,
      test,
      workload: workload(),
      fault: noFault,
      seed: 7,
    });
    const moved = graphSimulationIdentity({
      architecture: moveNodes(architecture),
      scenario,
      test: { ...test, checks: test.checks.map((check) => ({ ...check, label: "renamed" })) },
      workload: workload(),
      fault: noFault,
      seed: 7,
    });
    const threshold = graphSimulationIdentity({
      architecture,
      scenario,
      test: { ...test, checks: [{ ...test.checks[0]!, value: 11 }, test.checks[1]!] },
      workload: workload(),
      fault: noFault,
      seed: 7,
    });
    expect(moved).toBe(base);
    expect(threshold).not.toBe(base);
  });

  it("keeps a missing type list distinct from an empty type list", () => {
    const architecture = documentProcessingFixture();
    const missing = graphSimulationIdentity({
      architecture,
      scenario,
      test: { ...test, architectureChecks: [{ id: "arch-1", label: "queue", requirementId: "r1" }] },
      workload: workload(),
      fault: noFault,
      seed: 7,
    });
    const empty = graphSimulationIdentity({
      architecture,
      scenario,
      test: { ...test, architectureChecks: [{ id: "arch-1", label: "queue", requirementId: "r1", anyOfTypes: [] }] },
      workload: workload(),
      fault: noFault,
      seed: 7,
    });
    expect(missing).not.toBe(empty);
  });

  it("refuses to let a legacy result grade the graph engine", () => {
    expect(resultCanGradeEngine(LEGACY_ENGINE_VERSION, ENGINE_VERSION)).toBe(false);
    expect(resultCanGradeEngine(ENGINE_VERSION, ENGINE_VERSION)).toBe(true);
  });

  it("grades with the graph engine", () => {
    const scenario = SCENARIOS.find((item) => item.id === "document-processing");
    const test = scenario?.publicTests[0];
    expect(scenario && test).toBeTruthy();
    if (!scenario || !test) return;
    const architecture = documentProcessingFixture();
    const graded = evaluateScenarioTest(scenario, architecture, test, 7);
    const graph = runGraphSimulation({
      architecture,
      workload: { ...scenario.baseWorkload, ...test.workload },
      fault: test.fault,
      seed: 7,
      track: scenario.track,
    });
    expect(graded.engineVersion).toBe(ENGINE_VERSION);
    expect(graded.simulation?.throughput).toBe(graph.result?.throughput);
    expect(graded.simulation?.p95Ms).toBe(graph.result?.p95Ms);
    expect(graded.simulation?.errorRate).toBe(graph.result?.errorRate);
  });
});

describe("graph engine review regressions", () => {
  it("does not complete a 200/s pipeline that the database can finish at only 20/s", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 5000, maxConcurrency: 5000, replicas: 1, failureProbability: 0 } },
        { key: "db", type: "postgres", config: { readCapacity: 0, writeCapacity: 20, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
      ],
    );
    const outcome = run(architecture, "distributed", { arrivalRps: 200, readRatio: 0, writeRatio: 1, durationSec: 5 });
    expect(outcome.result).not.toBeNull();
    expect(outcome.result?.throughput ?? 999).toBeLessThan(40);
    expect(outcome.completedOriginal).toBeLessThan(150);
    expect(outcome.pendingOriginal).toBeGreaterThan(700);
    expect(outcome.conservation.maxAbsError).toBeLessThanOrEqual(1e-6);
    expect(outcome.completedOriginal + outcome.failedOriginal + outcome.pendingOriginal).toBeCloseTo(outcome.conservation.ingress, 6);
  });

  it("routes writes to a connected standby after failover", () => {
    const outcome = runGraphSimulation({
      architecture: documentProcessingFixture(),
      workload: workload({ arrivalRps: 40, durationSec: 20, readRatio: 0.3, writeRatio: 0.7 }),
      fault: { kind: "primary-failure", atSec: 4 },
      seed: 7,
      track: "distributed",
    });
    const standby = outcome.result?.nodes.find((node) => node.type === "db-standby");
    expect(outcome.result).not.toBeNull();
    expect(standby?.throughput ?? 0).toBeGreaterThan(0);
    expect(outcome.result?.recoverySec ?? 0).toBeGreaterThan(0);
  });

  it("delivers exhausted retries to a connected dead-letter queue", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000, failureProbability: 1, retryPolicy: "bounded", maxRetries: 1, processingMs: 5 } },
        { key: "dlq", type: "dead-letter-queue" },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
        ["api", "dlq"],
      ],
    );
    expect(compileArchitecture(architecture).diagnostics).toEqual([]);
    const outcome = run(architecture, "distributed", { arrivalRps: 10, readRatio: 1, writeRatio: 0, durationSec: 6 });
    const dlq = outcome.result?.nodes.find((node) => node.type === "dead-letter-queue");
    expect(outcome.failedOriginal).toBeGreaterThan(0);
    expect(dlq?.throughput ?? 0).toBeGreaterThan(0);
    expect(outcome.result?.dataLoss ?? 1).toBe(0);
  });

  it("keeps seeded failure results stable when ids and insertion order change", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000, failureProbability: 0.4, retryPolicy: "none", maxRetries: 0 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
      ],
    );
    const load = { arrivalRps: 30, readRatio: 1, writeRatio: 0, durationSec: 6 };
    const baseline = run(architecture, "distributed", load);
    const remapped = run(remapIds(architecture), "distributed", load);
    expect(remapped.failedOriginal).toBeCloseTo(baseline.failedOriginal, 6);
    expect(remapped.completedOriginal).toBeCloseTo(baseline.completedOriginal, 6);
    expect(remapped.result?.errorRate).toBe(baseline.result?.errorRate);
  });

  it("reports modeled context, cost, and tenant completion instead of placeholders", () => {
    const overflowing = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness", config: { tokenBudget: 1000 } },
        { key: "registry", type: "tool-registry", config: { exposedTools: 400, toolSchemaTokens: 200 } },
        { key: "context", type: "context-manager", config: { contextCapacity: 8000 } },
        { key: "llm", type: "llm-provider", config: { contextCapacity: 8000, requestsPerMinute: 6000 } },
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
    const overflow = runGraphSimulation({
      architecture: overflowing,
      workload: workload({ agentRunsPerSec: 3, tokensPerRun: 2000, durationSec: 10 }),
      fault: noFault,
      seed: 7,
      track: "agentic",
    });
    expect(overflow.result?.contextOverflows ?? 0).toBeGreaterThan(0);
    expect(overflow.result?.tokenConsumption ?? 0).toBeGreaterThan(0);
    expect(overflow.result?.estimatedCostUsd ?? 0).toBeGreaterThan(0);

    const document = run(documentProcessingFixture(), "distributed", { arrivalRps: 40, durationSec: 6 });
    expect(document.result?.estimatedCostUsd ?? 0).toBeGreaterThan(0);

    const starved = runGraphSimulation({
      architecture: campaignFixture(),
      workload: workload({ agentRunsPerSec: 2, durationSec: 6, heavyTenantShare: 0.9, tenants: 8 }),
      fault: { kind: "tenant-starvation", atSec: 2 },
      seed: 7,
      track: "agentic",
    });
    expect(starved.result?.lightTenantCompletion ?? 1).toBeLessThan(1);
  });

  it("rejects a non-cache-aside gateway split and emits no numeric grade", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "gateway", type: "api-gateway", config: { capacityPerReplica: 4000, maxConcurrency: 4000 } },
        { key: "queue", type: "message-queue" },
        { key: "worker", type: "worker" },
        { key: "db", type: "postgres" },
      ],
      [
        ["client", "gateway"],
        ["gateway", "queue", "async"],
        ["gateway", "worker"],
        ["queue", "worker"],
        ["worker", "db"],
      ],
    );
    const compiled = compileArchitecture(architecture);
    expect(compiled.graph).toBeNull();
    expect(compiled.diagnostics.some((item) => item.code === "AMBIGUOUS_ROUTE")).toBe(true);
    const outcome = run(architecture, "distributed", { arrivalRps: 20, durationSec: 5 });
    expect(outcome.result).toBeNull();
    expect(outcome.diagnostics.some((item) => item.code === "AMBIGUOUS_ROUTE")).toBe(true);
  });

  it("counts each dead-letter delivery once", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000, failureProbability: 1, retryPolicy: "none", maxRetries: 0, processingMs: 5 } },
        { key: "dlq", type: "dead-letter-queue" },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
        ["api", "dlq"],
      ],
    );
    const outcome = run(architecture, "distributed", { arrivalRps: 7, readRatio: 1, writeRatio: 0, durationSec: 5 });
    const dlq = outcome.result?.nodes.find((node) => node.type === "dead-letter-queue");
    expect(outcome.failedOriginal).toBe(35);
    expect(dlq?.throughput).toBe(7);
    expect(outcome.conservation.maxAbsError).toBeLessThanOrEqual(1e-6);
    expect(outcome.conservation.childMaxAbsError).toBeLessThanOrEqual(1e-6);
  });

  it("counts unauthorized execution when any reachable tool path is unprotected", () => {
    const mixed = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "harness", type: "agent-harness" },
        { key: "rbac", type: "rbac-service", config: { permissionFilter: true } },
        { key: "protected", type: "tool-execution" },
        { key: "open", type: "tool-execution" },
      ],
      [
        ["client", "harness"],
        ["harness", "rbac"],
        ["rbac", "protected"],
        ["harness", "open"],
      ],
    );
    const rbac = mixed.nodes.find((node) => node.type === "rbac-service");
    if (rbac) rbac.tenantScope = "tenant-north";
    const reversed = { ...mixed, nodes: [...mixed.nodes].reverse() };
    const runMixed = (architecture: Architecture) =>
      runGraphSimulation({
        architecture,
        workload: workload({ agentRunsPerSec: 4, durationSec: 6 }),
        fault: { kind: "unauthorized-tool", atSec: 1 },
        seed: 3,
        track: "agentic",
      });
    const baseline = runMixed(mixed);
    const swapped = runMixed(reversed);
    const remapped = runMixed(remapIds(mixed));
    expect(baseline.result?.unauthorizedExecutions ?? 0).toBeGreaterThan(0);
    expect(swapped.result?.unauthorizedExecutions).toBe(baseline.result?.unauthorizedExecutions);
    expect(remapped.result?.unauthorizedExecutions).toBe(baseline.result?.unauthorizedExecutions);
  });

  it("rejects ambiguous selector stores and keeps a single selector stable across order and ids", () => {
    const ambiguous = buildGraph(
      [
        { key: "browser", type: "browser-client" },
        { key: "app", type: "react-app", config: { mountedComponents: 24 } },
        { key: "narrow", type: "selector-store", config: { subscribersPerEvent: 4 } },
        { key: "wide", type: "selector-store", config: { subscribersPerEvent: 400 } },
      ],
      [
        ["browser", "app"],
        ["app", "narrow"],
        ["app", "wide"],
      ],
    );
    const reversed = { ...ambiguous, nodes: [...ambiguous.nodes].reverse() };
    for (const architecture of [ambiguous, reversed, remapIds(ambiguous)]) {
      const compiled = compileArchitecture(architecture);
      expect(compiled.graph).toBeNull();
      expect(compiled.diagnostics.some((item) => item.code === "AMBIGUOUS_ROUTE")).toBe(true);
      const outcome = runGraphSimulation({
        architecture,
        workload: workload({ eventsPerSec: 10, durationSec: 6 }),
        fault: noFault,
        seed: 7,
        track: "frontend",
      });
      expect(outcome.result).toBeNull();
      expect(outcome.diagnostics.some((item) => item.code === "AMBIGUOUS_ROUTE")).toBe(true);
    }

    const single = buildGraph(
      [
        { key: "browser", type: "browser-client" },
        { key: "app", type: "react-app", config: { mountedComponents: 24 } },
        { key: "narrow", type: "selector-store", config: { subscribersPerEvent: 4 } },
      ],
      [
        ["browser", "app"],
        ["app", "narrow"],
      ],
    );
    const load = { eventsPerSec: 10, durationSec: 6 };
    const baseline = run(single, "frontend", load).result;
    const swapped = run({ ...single, nodes: [...single.nodes].reverse() }, "frontend", load).result;
    const remapped = run(remapIds(single), "frontend", load).result;
    expect(baseline?.mainThreadUtilization).toBe(0.042);
    expect(swapped?.mainThreadUtilization).toBe(baseline?.mainThreadUtilization);
    expect(remapped?.mainThreadUtilization).toBe(baseline?.mainThreadUtilization);
  });

  it("measures light-tenant completion from workload, scheduling, and completed work", () => {
    const open = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000, failureProbability: 0 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
      ],
    );
    const unrestricted = runGraphSimulation({
      architecture: open,
      workload: workload({ arrivalRps: 2, durationSec: 5, readRatio: 1, writeRatio: 0, heavyTenantShare: 0.9, tenants: 8 }),
      fault: { kind: "tenant-starvation", atSec: 1 },
      seed: 7,
      track: "distributed",
    });
    expect(unrestricted.completedOriginal).toBe(10);
    expect(unrestricted.result?.lightTenantCompletion).toBe(1);

    const unfair = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "worker", type: "worker", config: { scheduling: "fifo", fairScheduling: false, perTenantLimit: 0, capacityPerReplica: 4, maxConcurrency: 4, failureProbability: 0 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
      ],
      [
        ["client", "worker"],
        ["worker", "db"],
      ],
    );
    const fair = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "worker", type: "worker", config: { scheduling: "fair", fairScheduling: true, perTenantLimit: 4, capacityPerReplica: 4, maxConcurrency: 4, failureProbability: 0 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
      ],
      [
        ["client", "worker"],
        ["worker", "db"],
      ],
    );
    const starvedLoad = { arrivalRps: 20, durationSec: 5, readRatio: 1, writeRatio: 0, heavyTenantShare: 0.9, tenants: 8 };
    const unfairStarved = runGraphSimulation({
      architecture: unfair,
      workload: workload(starvedLoad),
      fault: { kind: "tenant-starvation", atSec: 1 },
      seed: 7,
      track: "distributed",
    });
    const fairStarved = runGraphSimulation({
      architecture: fair,
      workload: workload(starvedLoad),
      fault: { kind: "tenant-starvation", atSec: 1 },
      seed: 7,
      track: "distributed",
    });
    expect(unfairStarved.completedOriginal).toBeLessThan(unfairStarved.conservation.ingress);
    expect(unfairStarved.result?.lightTenantCompletion ?? 1).toBeLessThan(fairStarved.result?.lightTenantCompletion ?? 0);
    expect(fairStarved.result?.lightTenantCompletion ?? 0).toBeGreaterThan(0);
  });

  it("bases agentic tokens, overflow, and budget enforcement on executed work", () => {
    const limited = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness", config: { tokenBudget: 0, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "llm", type: "llm-provider", config: { requestsPerMinute: 60, maxConcurrency: 1, contextCapacity: 128000, processingMs: 20 } },
      ],
      [
        ["client", "agent"],
        ["agent", "llm"],
      ],
    );
    const constrained = runGraphSimulation({
      architecture: limited,
      workload: workload({ agentRunsPerSec: 10, tokensPerRun: 1000, durationSec: 6 }),
      fault: noFault,
      seed: 7,
      track: "agentic",
    });
    expect(constrained.completedOriginal).toBeLessThan(constrained.conservation.ingress);
    expect(constrained.result?.tokenConsumption ?? 0).toBeCloseTo(constrained.completedOriginal * 1000, 0);
    expect(constrained.result?.tokenConsumption ?? 0).toBeLessThan(constrained.conservation.ingress * 1000);

    const overflowing = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness", config: { tokenBudget: 0, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "context", type: "context-manager", config: { contextCapacity: 4000 } },
        { key: "llm", type: "llm-provider", config: { contextCapacity: 4000, requestsPerMinute: 6000, maxConcurrency: 40 } },
      ],
      [
        ["client", "agent"],
        ["agent", "context"],
        ["context", "llm"],
      ],
    );
    const overflow = runGraphSimulation({
      architecture: overflowing,
      workload: workload({ agentRunsPerSec: 2, tokensPerRun: 2000, durationSec: 5 }),
      fault: noFault,
      seed: 7,
      track: "agentic",
    });
    expect(overflow.result?.contextOverflows ?? 0).toBeGreaterThan(1);
    expect(overflow.completedOriginal).toBe(0);
    expect(overflow.failedOriginal).toBeGreaterThan(0);

    const budgeted = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness", config: { tokenBudget: 0, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "llm", type: "llm-provider", config: { contextCapacity: 128000, requestsPerMinute: 6000, maxConcurrency: 40 } },
        { key: "budget", type: "token-budget", config: { tokenBudget: 2500 } },
      ],
      [
        ["client", "agent"],
        ["agent", "llm"],
        ["agent", "budget"],
      ],
    );
    const openBudget = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness", config: { tokenBudget: 0, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "llm", type: "llm-provider", config: { contextCapacity: 128000, requestsPerMinute: 6000, maxConcurrency: 40 } },
      ],
      [
        ["client", "agent"],
        ["agent", "llm"],
      ],
    );
    const budgetLoad = { agentRunsPerSec: 2, tokensPerRun: 1000, durationSec: 5 };
    const enforced = runGraphSimulation({
      architecture: budgeted,
      workload: workload(budgetLoad),
      fault: noFault,
      seed: 7,
      track: "agentic",
    });
    const open = runGraphSimulation({
      architecture: openBudget,
      workload: workload(budgetLoad),
      fault: noFault,
      seed: 7,
      track: "agentic",
    });
    expect(enforced.completedOriginal).toBeLessThan(open.completedOriginal);
    expect(enforced.result?.tokenConsumption ?? 0).toBeLessThanOrEqual(2500);
    expect(enforced.result?.tokenConsumption ?? 0).toBeGreaterThan(0);
    expect(enforced.result?.estimatedCostUsd ?? 0).toBeGreaterThan(0);
  });

  it("does not credit an unprotected approval path from a protected sibling", () => {
    const mixed = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "harness", type: "agent-harness" },
        { key: "approval", type: "approval-gate", config: { bindsApprovalToArgs: true } },
        { key: "tool-a", type: "tool-execution" },
        { key: "tool-b", type: "tool-execution" },
      ],
      [
        ["client", "harness"],
        ["harness", "approval"],
        ["approval", "tool-a"],
        ["harness", "tool-b"],
      ],
    );
    const runMixed = (architecture: Architecture) =>
      runGraphSimulation({
        architecture,
        workload: workload({ agentRunsPerSec: 2, durationSec: 6 }),
        fault: { kind: "approval-param-change", atSec: 1 },
        seed: 7,
        track: "agentic",
      });
    const baseline = runMixed(mixed);
    const reversed = runMixed({ ...mixed, nodes: [...mixed.nodes].reverse() });
    const remapped = runMixed(remapIds(mixed));
    expect(baseline.result?.alteredExecutions).toBe(1);
    expect(reversed.result?.alteredExecutions).toBe(baseline.result?.alteredExecutions);
    expect(remapped.result?.alteredExecutions).toBe(baseline.result?.alteredExecutions);

    const protectedRun = runGraphSimulation({
      architecture: campaignFixture(),
      workload: workload({ agentRunsPerSec: 2, durationSec: 6 }),
      fault: { kind: "approval-param-change", atSec: 1 },
      seed: 7,
      track: "agentic",
    });
    expect(protectedRun.result?.alteredExecutions).toBe(0);
  });

  it("applies context limits on the provider that actually executes the run", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness", config: { tokenBudget: 0, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "router", type: "model-router" },
        { key: "llm-a", type: "llm-provider", config: { contextCapacity: 4000, requestsPerMinute: 6000, maxConcurrency: 40, processingMs: 20 } },
        { key: "llm-b", type: "llm-provider", config: { contextCapacity: 128000, requestsPerMinute: 6000, maxConcurrency: 40, processingMs: 20 } },
      ],
      [
        ["client", "agent"],
        ["agent", "router"],
        ["router", "llm-a"],
        ["router", "llm-b"],
      ],
    );
    const outcome = runGraphSimulation({
      architecture,
      workload: workload({ agentRunsPerSec: 2, tokensPerRun: 1000, durationSec: 5 }),
      fault: noFault,
      seed: 7,
      track: "agentic",
    });
    expect(outcome.completedOriginal).toBeCloseTo(5, 5);
    expect(outcome.failedOriginal).toBeCloseTo(5, 5);
    expect(outcome.result?.contextOverflows ?? 0).toBeCloseTo(5, 5);
    expect(outcome.conservation.maxAbsError).toBeLessThanOrEqual(1e-6);

    const reversed = runGraphSimulation({
      architecture: { ...architecture, nodes: [...architecture.nodes].reverse() },
      workload: workload({ agentRunsPerSec: 2, tokensPerRun: 1000, durationSec: 5 }),
      fault: noFault,
      seed: 7,
      track: "agentic",
    });
    const remapped = runGraphSimulation({
      architecture: remapIds(architecture),
      workload: workload({ agentRunsPerSec: 2, tokensPerRun: 1000, durationSec: 5 }),
      fault: noFault,
      seed: 7,
      track: "agentic",
    });
    expect(reversed.completedOriginal).toBeCloseTo(outcome.completedOriginal, 5);
    expect(remapped.completedOriginal).toBeCloseTo(outcome.completedOriginal, 5);

    const bothOpen = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "agent", type: "agent-harness", config: { tokenBudget: 0, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "router", type: "model-router" },
        { key: "llm-a", type: "llm-provider", config: { contextCapacity: 128000, requestsPerMinute: 6000, maxConcurrency: 40, processingMs: 20 } },
        { key: "llm-b", type: "llm-provider", config: { contextCapacity: 128000, requestsPerMinute: 6000, maxConcurrency: 40, processingMs: 20 } },
      ],
      [
        ["client", "agent"],
        ["agent", "router"],
        ["router", "llm-a"],
        ["router", "llm-b"],
      ],
    );
    const open = runGraphSimulation({
      architecture: bothOpen,
      workload: workload({ agentRunsPerSec: 2, tokensPerRun: 1000, durationSec: 5 }),
      fault: noFault,
      seed: 7,
      track: "agentic",
    });
    expect(open.completedOriginal).toBeCloseTo(10, 5);
    expect(open.result?.contextOverflows ?? 0).toBe(0);
  });

  it("accounts for tenant completion from actual scheduling at the contention point", () => {
    const chain = (upFair: boolean, downFair: boolean) =>
      buildGraph(
        [
          { key: "client", type: "client" },
          {
            key: "up",
            type: "worker",
            config: {
              replicas: 1,
              scheduling: upFair ? "fair" : "fifo",
              fairScheduling: upFair,
              perTenantLimit: upFair ? 4 : 0,
              capacityPerReplica: 4,
              maxConcurrency: 4,
              failureProbability: 0,
            },
          },
          {
            key: "down",
            type: "worker",
            config: {
              replicas: 1,
              scheduling: downFair ? "fair" : "fifo",
              fairScheduling: downFair,
              perTenantLimit: downFair ? 4 : 0,
              capacityPerReplica: 500,
              maxConcurrency: 500,
              failureProbability: 0,
            },
          },
          { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
        ],
        [
          ["client", "up"],
          ["up", "down"],
          ["down", "db"],
        ],
      );
    const load = { arrivalRps: 20, durationSec: 5, readRatio: 1, writeRatio: 0, heavyTenantShare: 0.9, tenants: 8 };
    const open = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { capacityPerReplica: 2000, maxConcurrency: 2000, failureProbability: 0 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
      ],
      [
        ["client", "api"],
        ["api", "db"],
      ],
    );
    const unrestricted = runGraphSimulation({
      architecture: open,
      workload: workload({ ...load, arrivalRps: 2 }),
      fault: noFault,
      seed: 7,
      track: "distributed",
    });
    expect(unrestricted.completedOriginal).toBe(10);
    expect(unrestricted.result?.lightTenantCompletion).toBe(1);

    const unfair = runGraphSimulation({ architecture: chain(false, false), workload: workload(load), fault: noFault, seed: 7, track: "distributed" });
    const fair = runGraphSimulation({ architecture: chain(true, false), workload: workload(load), fault: noFault, seed: 7, track: "distributed" });
    const downstreamFair = runGraphSimulation({ architecture: chain(false, true), workload: workload(load), fault: noFault, seed: 7, track: "distributed" });
    expect(unfair.conservation.ingress).toBe(100);
    expect(unfair.completedOriginal).toBe(20);
    expect(unfair.pendingOriginal).toBe(80);
    expect(unfair.result?.lightTenantCompletion).toBe(0);
    expect(fair.completedOriginal).toBe(20);
    expect(fair.result?.lightTenantCompletion ?? 0).toBeGreaterThan(unfair.result?.lightTenantCompletion ?? 1);
    expect(downstreamFair.completedOriginal).toBe(unfair.completedOriginal);
    expect(downstreamFair.pendingOriginal).toBe(unfair.pendingOriginal);
    expect(downstreamFair.result?.lightTenantCompletion).toBe(unfair.result?.lightTenantCompletion);
    expect(unfair.conservation.maxAbsError).toBeLessThanOrEqual(1e-6);
    expect(fair.conservation.maxAbsError).toBeLessThanOrEqual(1e-6);
    expect(downstreamFair.conservation.maxAbsError).toBeLessThanOrEqual(1e-6);

    const downstreamArchitecture = chain(false, true);
    const reversed = runGraphSimulation({
      architecture: { ...downstreamArchitecture, nodes: [...downstreamArchitecture.nodes].reverse() },
      workload: workload(load),
      fault: noFault,
      seed: 7,
      track: "distributed",
    });
    const remapped = runGraphSimulation({
      architecture: remapIds(downstreamArchitecture),
      workload: workload(load),
      fault: noFault,
      seed: 7,
      track: "distributed",
    });
    expect(reversed.completedOriginal).toBe(unfair.completedOriginal);
    expect(reversed.result?.lightTenantCompletion).toBe(unfair.result?.lightTenantCompletion);
    expect(remapped.completedOriginal).toBe(unfair.completedOriginal);
    expect(remapped.result?.lightTenantCompletion).toBe(unfair.result?.lightTenantCompletion);
  });

  it("does not credit mixed checkpoint, lease, retry, idempotency, or reconciliation paths", () => {
    const mixedWorkflow = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "harness", type: "agent-harness" },
        { key: "queue", type: "message-queue", config: { visibilityTimeoutSec: 30, maxRetries: 3 } },
        { key: "workflow", type: "workflow-engine", config: { maxRetries: 5, checkpointEnabled: true } },
        { key: "checkpoint", type: "checkpoint-store" },
        { key: "tool-a", type: "tool-execution" },
        { key: "idem", type: "idempotency-store" },
        { key: "tool-b", type: "tool-execution" },
      ],
      [
        ["client", "harness"],
        ["harness", "queue", "async"],
        ["queue", "workflow", "async"],
        ["workflow", "tool-a"],
        ["workflow", "checkpoint"],
        ["tool-a", "idem"],
        ["harness", "tool-b"],
      ],
    );
    const faults = ["crash-before-effect", "crash-after-effect", "redelivery", "external-timeout"] as const;
    const measure = (architecture: Architecture, kind: (typeof faults)[number]) =>
      runGraphSimulation({
        architecture,
        workload: workload({ agentRunsPerSec: 2, durationSec: 6 }),
        fault: { kind, atSec: 1 },
        seed: 7,
        track: "agentic",
      }).result;
    for (const kind of faults) {
      const baseline = measure(mixedWorkflow, kind);
      const reversed = measure({ ...mixedWorkflow, nodes: [...mixedWorkflow.nodes].reverse() }, kind);
      const remapped = measure(remapIds(mixedWorkflow), kind);
      expect(baseline, kind).not.toBeNull();
      expect(reversed?.workflowRecovered).toBe(baseline?.workflowRecovered);
      expect(reversed?.duplicateSideEffects).toBe(baseline?.duplicateSideEffects);
      expect(reversed?.blindRetries).toBe(baseline?.blindRetries);
      expect(reversed?.safeResolutions).toBe(baseline?.safeResolutions);
      expect(remapped?.workflowRecovered).toBe(baseline?.workflowRecovered);
      expect(remapped?.duplicateSideEffects).toBe(baseline?.duplicateSideEffects);
      expect(remapped?.blindRetries).toBe(baseline?.blindRetries);
      expect(remapped?.safeResolutions).toBe(baseline?.safeResolutions);
    }
    expect(measure(mixedWorkflow, "crash-before-effect")?.workflowRecovered).toBe(0);
    expect(measure(mixedWorkflow, "redelivery")?.duplicateSideEffects).toBe(1);
    expect(measure(mixedWorkflow, "crash-after-effect")?.blindRetries).toBe(1);
    expect(measure(mixedWorkflow, "external-timeout")?.safeResolutions).toBe(0);

    const protectedCrash = measure(campaignFixture(), "crash-before-effect");
    const protectedRedelivery = measure(campaignFixture(), "redelivery");
    const protectedReconcile = measure(campaignFixture(), "crash-after-effect");
    const protectedTimeout = measure(campaignFixture(), "external-timeout");
    expect(protectedCrash?.workflowRecovered).toBe(1);
    expect(protectedRedelivery?.duplicateSideEffects).toBe(0);
    expect(protectedReconcile?.blindRetries).toBe(0);
    expect(protectedTimeout?.safeResolutions).toBe(1);
  });

  it("keeps context and budget limits on the path that actually carried the run", () => {
    const contextGraph = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "harness-a", type: "agent-harness", config: { tokenBudget: 0, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "harness-b", type: "agent-harness", config: { tokenBudget: 0, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "context", type: "context-manager", config: { contextCapacity: 4000 } },
        { key: "llm", type: "llm-provider", config: { contextCapacity: 128000, requestsPerMinute: 6000, maxConcurrency: 40, processingMs: 20 } },
      ],
      [
        ["client", "harness-a"],
        ["client", "harness-b"],
        ["harness-a", "context"],
        ["context", "llm"],
        ["harness-b", "llm"],
      ],
    );
    const contextLoad = { agentRunsPerSec: 2, tokensPerRun: 1000, durationSec: 5 };
    const measureContext = (architecture: Architecture) =>
      runGraphSimulation({
        architecture,
        workload: workload(contextLoad),
        fault: noFault,
        seed: 7,
        track: "agentic",
      });
    const contextRun = measureContext(contextGraph);
    const contextReversed = measureContext({ ...contextGraph, nodes: [...contextGraph.nodes].reverse() });
    const contextRemapped = measureContext(remapIds(contextGraph));
    expect(contextRun.completedOriginal).toBe(5);
    expect(contextRun.failedOriginal).toBe(5);
    expect(contextRun.result?.contextOverflows).toBe(5);
    expect(contextReversed.completedOriginal).toBe(contextRun.completedOriginal);
    expect(contextReversed.failedOriginal).toBe(contextRun.failedOriginal);
    expect(contextReversed.result?.contextOverflows).toBe(contextRun.result?.contextOverflows);
    expect(contextRemapped.completedOriginal).toBe(contextRun.completedOriginal);
    expect(contextRemapped.failedOriginal).toBe(contextRun.failedOriginal);
    expect(contextRemapped.result?.contextOverflows).toBe(contextRun.result?.contextOverflows);

    const budgetGraph = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "harness-a", type: "agent-harness", config: { tokenBudget: 1000, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "harness-b", type: "agent-harness", config: { tokenBudget: 0, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "llm", type: "llm-provider", config: { contextCapacity: 128000, requestsPerMinute: 6000, maxConcurrency: 40, processingMs: 20 } },
      ],
      [
        ["client", "harness-a"],
        ["client", "harness-b"],
        ["harness-a", "llm"],
        ["harness-b", "llm"],
      ],
    );
    const measureBudget = (architecture: Architecture) =>
      runGraphSimulation({
        architecture,
        workload: workload(contextLoad),
        fault: noFault,
        seed: 7,
        track: "agentic",
      });
    const budgetRun = measureBudget(budgetGraph);
    const budgetReversed = measureBudget({ ...budgetGraph, nodes: [...budgetGraph.nodes].reverse() });
    const budgetRemapped = measureBudget(remapIds(budgetGraph));
    expect(budgetRun.completedOriginal).toBe(6);
    expect(budgetRun.failedOriginal).toBe(4);
    expect(budgetRun.result?.tokenConsumption).toBe(6000);
    expect(budgetReversed.completedOriginal).toBe(budgetRun.completedOriginal);
    expect(budgetReversed.failedOriginal).toBe(budgetRun.failedOriginal);
    expect(budgetReversed.result?.tokenConsumption).toBe(budgetRun.result?.tokenConsumption);
    expect(budgetRemapped.completedOriginal).toBe(budgetRun.completedOriginal);
    expect(budgetRemapped.failedOriginal).toBe(budgetRun.failedOriginal);
    expect(budgetRemapped.result?.tokenConsumption).toBe(budgetRun.result?.tokenConsumption);

    const sharedBudget = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "harness-a", type: "agent-harness", config: { tokenBudget: 0, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "harness-b", type: "agent-harness", config: { tokenBudget: 0, capacityPerReplica: 50, maxConcurrency: 50 } },
        { key: "budget", type: "token-budget", config: { tokenBudget: 1000 } },
        { key: "llm", type: "llm-provider", config: { contextCapacity: 128000, requestsPerMinute: 6000, maxConcurrency: 40, processingMs: 20 } },
      ],
      [
        ["client", "harness-a"],
        ["client", "harness-b"],
        ["harness-a", "llm"],
        ["harness-a", "budget"],
        ["harness-b", "llm"],
        ["harness-b", "budget"],
      ],
    );
    const shared = measureBudget(sharedBudget);
    expect(shared.completedOriginal).toBe(1);
    expect(shared.failedOriginal).toBe(9);
    expect(shared.result?.tokenConsumption).toBe(1000);
  });

  it("enforces a per-tenant rate across every microstep in the tick", () => {
    const architecture = buildGraph(
      [
        { key: "client", type: "client" },
        {
          key: "worker",
          type: "worker",
          config: {
            replicas: 1,
            capacityPerReplica: 100,
            maxConcurrency: 100,
            perTenantLimit: 1,
            fairScheduling: true,
            scheduling: "fair",
            failureProbability: 0,
          },
        },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
      ],
      [
        ["client", "worker"],
        ["worker", "db"],
      ],
    );
    const load = { arrivalRps: 20, durationSec: 5, readRatio: 1, writeRatio: 0, tenants: 1 };
    const measure = (graph: Architecture) =>
      runGraphSimulation({
        architecture: graph,
        workload: workload(load),
        fault: noFault,
        seed: 7,
        track: "distributed",
      });
    const outcome = measure(architecture);
    const reversed = measure({ ...architecture, nodes: [...architecture.nodes].reverse() });
    const remapped = measure(remapIds(architecture));
    const worker = outcome.result?.nodes.find((node) => node.type === "worker");
    const database = outcome.result?.nodes.find((node) => node.type === "postgres");
    expect(outcome.completedOriginal).toBe(5);
    expect(outcome.pendingOriginal).toBe(95);
    expect(outcome.conservation.ingress).toBe(100);
    expect(outcome.conservation.maxAbsError).toBeLessThanOrEqual(1e-6);
    expect(worker?.throughput).toBe(1);
    expect(database?.throughput).toBe(1);
    expect(reversed.completedOriginal).toBe(outcome.completedOriginal);
    expect(reversed.pendingOriginal).toBe(outcome.pendingOriginal);
    expect(remapped.completedOriginal).toBe(outcome.completedOriginal);
    expect(remapped.pendingOriginal).toBe(outcome.pendingOriginal);
  });

  it("exercises public and hidden checks for all three scenario tracks", () => {
    for (const scenario of SCENARIOS) {
      const architecture =
        scenario.track === "agentic" ? campaignFixture() : scenario.track === "frontend" ? agentMonitorFixture() : documentProcessingFixture();
      for (const test of [...scenario.publicTests, ...scenario.hiddenTests]) {
        const outcome = runGraphSimulation({
          architecture,
          workload: { ...scenario.baseWorkload, ...test.workload },
          fault: test.fault,
          seed: 7,
          track: scenario.track,
        });
        expect(outcome.diagnostics, `${scenario.id} ${test.id}`).toEqual([]);
        expect(outcome.result, `${scenario.id} ${test.id}`).not.toBeNull();
      }
    }
  }, 20_000);
});
