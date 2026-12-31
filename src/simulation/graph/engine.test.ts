import { describe, expect, it } from "vitest";
import { evaluateScenarioTest } from "../../grading/evaluate";
import { SCENARIOS } from "../../scenarios/catalog";
import { runSimulation } from "../engine";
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
        { key: "queue", type: "message-queue" },
        { key: "worker-a", type: "worker", config: { replicas: 1, capacityPerReplica: 5, maxConcurrency: 5 } },
        { key: "worker-b", type: "worker", config: { replicas: 4, capacityPerReplica: 500, maxConcurrency: 500 } },
        { key: "db", type: "postgres", config: { readCapacity: 4000, writeCapacity: 2000, connectionPool: 200 } },
      ],
      [
        ["client", "gateway"],
        ["gateway", "queue", "async"],
        ["queue", "worker-a", "async"],
        ["gateway", "worker-b"],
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

  it("leaves the active grader on the legacy engine", () => {
    const scenario = SCENARIOS.find((item) => item.id === "document-processing");
    const test = scenario?.publicTests[0];
    expect(scenario && test).toBeTruthy();
    if (!scenario || !test) return;
    const architecture = documentProcessingFixture();
    const graded = evaluateScenarioTest(scenario, architecture, test, 7);
    const legacy = runSimulation({
      architecture,
      workload: { ...scenario.baseWorkload, ...test.workload },
      fault: test.fault,
      seed: 7,
      track: scenario.track,
    });
    expect(graded.simulation.throughput).toBe(legacy.throughput);
    expect(graded.simulation.p95Ms).toBe(legacy.p95Ms);
    expect(graded.simulation.errorRate).toBe(legacy.errorRate);
  });
});
