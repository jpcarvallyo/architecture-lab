import { describe, expect, it } from "vitest";
import { createNode } from "../../domain/architecture";
import type { Architecture } from "../../domain/types";
import { getScenario } from "../../scenarios/catalog";
import noBrowser from "../../../docs/design/fixtures/monitoring-console-no-browser-ui.json";
import noStandby from "../../../docs/design/fixtures/document-processing-no-standby.json";
import fourWorkers from "../../../docs/design/fixtures/document-processing-4-workers.json";
import { runGraphSimulation } from "./engine";
import { ENGINE_VERSION } from "./types";

function scenarioTest(scenarioId: string, testId: string) {
  const scenario = getScenario(scenarioId);
  if (!scenario) throw new Error(scenarioId);
  const test = [...scenario.publicTests, ...scenario.hiddenTests].find((item) => item.id === testId);
  if (!test) throw new Error(testId);
  return { scenario, test };
}

function runFixture(scenarioId: string, architecture: Architecture, testId: string, seed = 42) {
  const { scenario, test } = scenarioTest(scenarioId, testId);
  return runGraphSimulation({
    architecture,
    workload: { ...scenario.baseWorkload, ...test.workload },
    fault: test.fault,
    seed,
    track: scenario.track,
  });
}

describe("activation blockers", () => {
  it("does not score a frontend flood when no React application is reachable", () => {
    const outcome = runFixture("agent-monitor", noBrowser as Architecture, "fm-flood");
    expect(outcome.result).toBeNull();
    expect(outcome.diagnostics.some((item) => item.code === "NO_FRONTEND_APP")).toBe(true);
    expect(outcome.engineVersion).toBe(ENGINE_VERSION);
  });

  it("keeps peak results stable when an unreachable component is added", () => {
    const baseline = runFixture("document-processing", noStandby as Architecture, "dp-peak");
    const padded: Architecture = {
      ...(noStandby as Architecture),
      nodes: [
        ...(noStandby as Architecture).nodes,
        { ...createNode("cdn", { x: 960, y: 480 }, "Unused edge cache"), id: "node_unused_cdn" },
      ],
    };
    const extra = runFixture("document-processing", padded, "dp-peak");
    expect(baseline.result).not.toBeNull();
    expect(extra.result).not.toBeNull();
    expect(extra.result?.p95Ms).toBe(baseline.result?.p95Ms);
    expect(extra.result?.throughput).toBe(baseline.result?.throughput);
    expect(extra.pendingOriginal).toBe(baseline.pendingOriginal);
  });

  it("does not present unrecovered primary failure as successful recovery", () => {
    const outcome = runFixture("document-processing", noStandby as Architecture, "dp-primary");
    expect(outcome.result).not.toBeNull();
    expect(outcome.pendingOriginal).toBeGreaterThan(0);
    expect(outcome.result?.recoverySec).toBe(Number.POSITIVE_INFINITY);
    expect(outcome.result?.availability ?? 1).toBeLessThan(0.7);
  });

  it("reports recovery beyond the observation window as unrecovered", () => {
    const architecture = fourWorkers as Architecture;
    const delayed: Architecture = {
      ...architecture,
      nodes: architecture.nodes.map((node) => (
        node.type === "db-standby" ? { ...node, config: { ...node.config, failoverSec: 40 } } : node
      )),
    };
    const outcome = runFixture("document-processing", delayed, "dp-primary");
    expect(outcome.result?.recoverySec).toBe(Number.POSITIVE_INFINITY);
    expect(outcome.result?.availability ?? 1).toBeLessThan(0.7);
  });

  it("keeps in-window standby failover as successful recovery", () => {
    const outcome = runFixture("document-processing", fourWorkers as Architecture, "dp-primary");
    expect(outcome.result?.recoverySec).toBe(8);
    expect(outcome.result?.availability ?? 0).toBeGreaterThanOrEqual(0.7);
  });

  it("does not report recovery when failover lands on the observation boundary", () => {
    const architecture = fourWorkers as Architecture;
    const boundary: Architecture = {
      ...architecture,
      nodes: architecture.nodes.map((node) => (
        node.type === "db-standby" ? { ...node, config: { ...node.config, failoverSec: 16 } } : node
      )),
    };
    const outcome = runFixture("document-processing", boundary, "dp-primary");
    expect(outcome.completedOriginal).toBe(420);
    expect(outcome.pendingOriginal).toBe(1980);
    expect(outcome.result?.nodes.find((node) => node.type === "db-standby")?.throughput ?? 0).toBe(0);
    expect(outcome.result?.recoverySec).toBe(Number.POSITIVE_INFINITY);
    expect(outcome.result?.availability ?? 1).toBeLessThan(0.7);
  });

  it("does not report recovery when failover falls between the last tick and the window end", () => {
    const architecture = fourWorkers as Architecture;
    const unaligned: Architecture = {
      ...architecture,
      nodes: architecture.nodes.map((node) => (
        node.type === "db-standby" ? { ...node, config: { ...node.config, failoverSec: 15.6 } } : node
      )),
    };
    const outcome = runFixture("document-processing", unaligned, "dp-primary");
    expect(outcome.result?.nodes.find((node) => node.type === "db-standby")?.throughput ?? 0).toBe(0);
    expect(outcome.result?.recoverySec).toBe(Number.POSITIVE_INFINITY);
    expect(outcome.result?.availability ?? 1).toBeLessThan(0.7);
  });
});
