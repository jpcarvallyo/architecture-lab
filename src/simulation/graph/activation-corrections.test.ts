import { describe, expect, it } from "vitest";
import { applyCommand } from "../../domain/commands";
import { emptyArchitecture } from "../../domain/architecture";
import type { Architecture, ComponentType } from "../../domain/types";
import { evaluateScenarioTest } from "../../grading/evaluate";
import { getScenario } from "../../scenarios/catalog";
import fourWorkers from "../../../docs/design/fixtures/document-processing-4-workers.json";
import { runGraphSimulation } from "./engine";
import { workload } from "../test-graph";

function peakTopology(queueToWorker: "sync" | "async", replicas: number, capacityPerReplica: number): Architecture {
  let architecture = emptyArchitecture();
  const ids: string[] = [];
  for (const type of ["client", "api-gateway", "message-queue", "worker", "postgres"] as ComponentType[]) {
    const added = applyCommand(architecture, { type: "add_component", componentType: type });
    if (!added.ok || !added.createdId) throw new Error(added.error);
    architecture = added.architecture;
    ids.push(added.createdId);
  }
  const kinds = ["sync", "sync", queueToWorker, "sync"] as const;
  for (let index = 0; index < kinds.length; index += 1) {
    const connected = applyCommand(architecture, {
      type: "connect_components",
      sourceId: ids[index]!,
      targetId: ids[index + 1]!,
      kind: kinds[index],
    });
    if (!connected.ok) throw new Error(connected.error);
    architecture = connected.architecture;
  }
  const worker = architecture.nodes.find((node) => node.type === "worker");
  if (!worker) throw new Error("worker");
  const updated = applyCommand(architecture, {
    type: "update_component",
    nodeId: worker.id,
    config: { replicas, capacityPerReplica, maxConcurrency: replicas * capacityPerReplica },
  });
  if (!updated.ok) throw new Error(updated.error);
  return updated.architecture;
}

function peakOutcome(architecture: Architecture, seed = 42) {
  const scenario = getScenario("document-processing");
  const test = scenario?.publicTests.find((item) => item.id === "dp-peak");
  if (!scenario || !test) throw new Error("dp-peak");
  return evaluateScenarioTest(scenario, architecture, test, seed);
}

describe("peak-load queue wait", () => {
  it("fails the seed 42 synchronous peak that leaves about 10000 jobs pending", () => {
    const outcome = peakOutcome(peakTopology("sync", 2, 200));
    const simulation = outcome.simulation;
    expect(simulation).toBeTruthy();
    expect(simulation?.throughput).toBeGreaterThan(350);
    expect(simulation?.throughput).toBeLessThan(450);
    expect(simulation?.queueDepthPeak).toBeGreaterThan(5000);
    expect(simulation?.p95Ms).toBeGreaterThan(2500);
    expect(outcome.passed).toBe(false);
    expect(outcome.checks.find((check) => check.label === "Peak p95")?.expected).toBe("p95Ms <= 2500");
  });

  it("still fails the seed 42 asynchronous peak on the same undersized pool", () => {
    const outcome = peakOutcome(peakTopology("async", 2, 200));
    expect(outcome.simulation?.p95Ms).toBeGreaterThan(2500);
    expect(outcome.passed).toBe(false);
  });

  it("keeps a scaled synchronous pool able to pass peak load", () => {
    const outcome = peakOutcome(peakTopology("sync", 8, 200));
    expect(outcome.simulation?.p95Ms).toBeLessThanOrEqual(2500);
    expect(outcome.passed).toBe(true);
  });

  it("keeps the four-worker peak fixture passing at seed 42", () => {
    const outcome = peakOutcome(fourWorkers as Architecture);
    expect(outcome.simulation?.p95Ms).toBeLessThanOrEqual(2500);
    expect(outcome.passed).toBe(true);
  });

  it("keeps synchronous delivery faster than the same path with one asynchronous hop", () => {
    const load = workload({ arrivalRps: 40, durationSec: 6, readRatio: 0, writeRatio: 1 });
    const sync = runGraphSimulation({
      architecture: peakTopology("sync", 2, 200),
      workload: load,
      fault: { kind: "none", atSec: 0 },
      seed: 42,
      track: "distributed",
    });
    const asyncRun = runGraphSimulation({
      architecture: peakTopology("async", 2, 200),
      workload: load,
      fault: { kind: "none", atSec: 0 },
      seed: 42,
      track: "distributed",
    });
    expect(sync.result?.p95Ms).toBeLessThan(asyncRun.result?.p95Ms ?? 0);
    expect(sync.result?.throughput).toBeGreaterThan(30);
    expect(asyncRun.result?.throughput).toBeGreaterThan(30);
  });
});

describe("capacity health", () => {
  it("leaves a high-capacity client healthy while peak workers are saturated", () => {
    const outcome = peakOutcome(peakTopology("sync", 2, 200));
    const client = outcome.simulation?.nodes.find((node) => node.type === "client");
    const worker = outcome.simulation?.nodes.find((node) => node.type === "worker");
    expect(client?.utilization).toBeLessThan(0.75);
    expect(client?.health).toBe("healthy");
    expect(worker?.utilization).toBeGreaterThan(0.95);
    expect(worker?.health).toBe("saturated");
  });

  it("marks an accumulating queue unhealthy and does not call an overloaded async worker healthy", () => {
    const outcome = peakOutcome(peakTopology("async", 2, 200));
    const queue = outcome.simulation?.nodes.find((node) => node.type === "message-queue");
    const worker = outcome.simulation?.nodes.find((node) => node.type === "worker");
    expect(queue?.queueDepth).toBeGreaterThan(1000);
    expect(queue?.health).not.toBe("healthy");
    expect(worker?.queueDepth).toBeGreaterThan(100);
    expect(worker?.health).not.toBe("healthy");
    expect(outcome.simulation?.bottleneckLabel).not.toBe("Client");
  });

  it("keeps headroom components healthy on the passing four-worker peak fixture", () => {
    const outcome = peakOutcome(fourWorkers as Architecture);
    const client = outcome.simulation?.nodes.find((node) => node.type === "client");
    const worker = outcome.simulation?.nodes.find((node) => node.type === "worker");
    expect(outcome.passed).toBe(true);
    expect(client?.health).toBe("healthy");
    expect(client?.utilization).toBeLessThan(0.75);
    expect(worker?.health).not.toBe("saturated");
  });
});
