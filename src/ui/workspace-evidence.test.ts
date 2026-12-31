import { describe, expect, it } from "vitest";
import type { Architecture } from "../domain/types";
import { evaluateScenarioTest } from "../grading/evaluate";
import { getScenario } from "../scenarios/catalog";
import twoWorkers from "../../docs/design/fixtures/document-processing-2-workers.json";
import fourWorkers from "../../docs/design/fixtures/document-processing-4-workers.json";
import noStandby from "../../docs/design/fixtures/document-processing-no-standby.json";
import noBrowser from "../../docs/design/fixtures/monitoring-console-no-browser-ui.json";

const FIXTURES = {
  "document-processing-2-workers": twoWorkers,
  "document-processing-4-workers": fourWorkers,
  "document-processing-no-standby": noStandby,
  "monitoring-console-no-browser-ui": noBrowser,
} as Record<string, Architecture>;
import {
  describeOutcome,
  evidenceFreshness,
  evidenceIdentity,
  mergePublicRun,
  progressStep,
  requirementVerdict,
} from "./workspace-evidence";

function fixture(name: string): Architecture {
  const architecture = FIXTURES[name];
  if (!architecture) throw new Error(name);
  return architecture;
}

function publicOutcome(scenarioId: string, architecture: Architecture, testId: string) {
  const scenario = getScenario(scenarioId);
  if (!scenario) throw new Error(scenarioId);
  const test = scenario.publicTests.find((item) => item.id === testId);
  if (!test) throw new Error(testId);
  return { scenario, outcome: evaluateScenarioTest(scenario, architecture, test, 42) };
}

describe("evidence identity", () => {
  it("changes when a node moves, even if the revision number stays the same", () => {
    const architecture = fixture("document-processing-2-workers");
    const moved = {
      ...architecture,
      nodes: architecture.nodes.map((node, index) => (
        index === 0 ? { ...node, position: { x: node.position.x + 40, y: node.position.y } } : node
      )),
    };
    expect(evidenceIdentity(moved, "dp-peak", 42)).not.toBe(evidenceIdentity(architecture, "dp-peak", 42));
    expect(moved.revision).toBe(architecture.revision);
  });

  it("changes when tenant scope, trust zone, data owner, seed, or test context changes", () => {
    const architecture = fixture("document-processing-2-workers");
    const base = evidenceIdentity(architecture, "dp-peak", 42);
    const node = architecture.nodes[0];
    expect(evidenceIdentity({
      ...architecture,
      nodes: [{ ...node, tenantScope: "tenant-b" }, ...architecture.nodes.slice(1)],
    }, "dp-peak", 42)).not.toBe(base);
    expect(evidenceIdentity({
      ...architecture,
      nodes: [{ ...node, trustZone: "restricted" }, ...architecture.nodes.slice(1)],
    }, "dp-peak", 42)).not.toBe(base);
    expect(evidenceIdentity({
      ...architecture,
      nodes: [{ ...node, dataOwner: "ops" }, ...architecture.nodes.slice(1)],
    }, "dp-peak", 42)).not.toBe(base);
    expect(evidenceIdentity(architecture, "dp-peak", 7)).not.toBe(base);
    expect(evidenceIdentity(architecture, "dp-normal", 42)).not.toBe(base);
  });

  it("treats a missing session key as unverified, even when the revision matches", () => {
    const architecture = fixture("document-processing-2-workers");
    const key = evidenceIdentity(architecture, "dp-peak", 42);
    expect(evidenceFreshness(undefined, key)).toBe("unverified");
    expect(evidenceFreshness(key, key)).toBe("current");
    expect(evidenceFreshness(key, evidenceIdentity({ ...architecture, revision: architecture.revision }, "dp-normal", 42))).toBe("stale");
  });
});

describe("requirement verdicts", () => {
  const scenario = getScenario("document-processing");
  if (!scenario) throw new Error("document-processing");

  it("does not read hidden tests when deciding public coverage", () => {
    const verdict = requirementVerdict({
      requirementId: "dp-db",
      publicTests: scenario.publicTests,
      results: [],
      freshness: "current",
      revision: 1,
    });
    expect(verdict.text).toBe("No public test covers this");
    expect(JSON.stringify(scenario.publicTests)).not.toContain("dp-primary");
  });

  it("reports not tested, not met, met, and a stale revision suffix", () => {
    const architecture = fixture("document-processing-2-workers");
    const peak = publicOutcome("document-processing", architecture, "dp-peak").outcome;
    expect(requirementVerdict({
      requirementId: "dp-peak",
      publicTests: scenario.publicTests,
      results: [],
      freshness: "current",
      revision: 1,
    }).text).toBe("Not tested yet");

    const failed = requirementVerdict({
      requirementId: "dp-peak",
      publicTests: scenario.publicTests,
      results: [peak],
      freshness: "current",
      revision: peak.simulation.architectureRevision,
    });
    expect(failed.text.startsWith("Not met.")).toBe(true);
    expect(failed.text).toContain(peak.checks.find((check) => !check.passed)?.label ?? "");
    expect(failed.tone).toBe("fail");

    const passing = publicOutcome("document-processing", fixture("document-processing-4-workers"), "dp-peak").outcome;
    expect(requirementVerdict({
      requirementId: "dp-peak",
      publicTests: scenario.publicTests,
      results: [passing],
      freshness: "current",
      revision: passing.simulation.architectureRevision,
    }).text).toBe("Met in Peak load");

    expect(requirementVerdict({
      requirementId: "dp-peak",
      publicTests: scenario.publicTests,
      results: [peak],
      freshness: "stale",
      revision: 38,
    }).text).toContain("at rev 38");

    expect(requirementVerdict({
      requirementId: "dp-peak",
      publicTests: scenario.publicTests,
      results: [peak],
      freshness: "unverified",
      revision: peak.simulation.architectureRevision,
    }).text).toContain("unverified");
  });
});

describe("progress step", () => {
  const scenario = getScenario("document-processing");
  if (!scenario) throw new Error("document-processing");

  it("is derived from the canvas, public results, and evidence freshness", () => {
    expect(progressStep({ nodeCount: 0, publicTests: scenario.publicTests, results: [], freshness: "current" })).toBe("Understand");
    expect(progressStep({ nodeCount: 3, publicTests: scenario.publicTests, results: [], freshness: "current" })).toBe("Build");
    const failing = publicOutcome("document-processing", fixture("document-processing-2-workers"), "dp-peak").outcome;
    expect(progressStep({ nodeCount: 3, publicTests: scenario.publicTests, results: [failing], freshness: "current" })).toBe("Build");
    expect(progressStep({ nodeCount: 3, publicTests: scenario.publicTests, results: [failing], freshness: "stale" })).toBe("Test");
    const passing = scenario.publicTests.map((test) => publicOutcome("document-processing", fixture("document-processing-4-workers"), test.id).outcome);
    expect(progressStep({ nodeCount: 3, publicTests: scenario.publicTests, results: passing, freshness: "current" })).toBe("Explain");
    expect(progressStep({ nodeCount: 3, publicTests: scenario.publicTests, results: passing, freshness: "unverified" })).toBe("Test");
  });
});

describe("describeOutcome", () => {
  it("names a saturated worker on the failing peak fixture and does not call throughput a maximum", () => {
    const { scenario, outcome } = publicOutcome("document-processing", fixture("document-processing-2-workers"), "dp-peak");
    const described = describeOutcome(outcome, scenario);
    const worker = outcome.simulation.nodes.find((node) => node.type === "worker");
    expect(outcome.passed).toBe(false);
    expect(worker?.health).toBe("saturated");
    expect(described.heading).toContain("Peak load");
    expect(described.body).toContain(worker?.label ?? "worker");
    expect(`${described.heading} ${described.body}`).not.toMatch(/max/i);
  });

  it("does not blame a healthy node when the missing piece is the React application", () => {
    const { scenario, outcome } = publicOutcome("agent-monitor", fixture("monitoring-console-no-browser-ui"), "fm-normal");
    const described = describeOutcome(outcome, scenario);
    expect(outcome.simulation.nodes.every((node) => node.health === "healthy" || node.health === "warn")).toBe(true);
    expect(described.body).toMatch(/React application/);
    for (const node of outcome.simulation.nodes) {
      expect(described.body).not.toContain(node.label);
    }
  });

  it("says recovery never happened when the standby check is missing", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const hidden = scenario.hiddenTests.find((test) => test.id === "dp-primary");
    if (!hidden) throw new Error("dp-primary");
    const outcome = evaluateScenarioTest(scenario, fixture("document-processing-no-standby"), hidden, 42);
    const described = describeOutcome(outcome, scenario);
    expect(outcome.simulation.recoverySec).toBe(Number.POSITIVE_INFINITY);
    expect(`${described.heading} ${described.body}`).toMatch(/standby|Never|missing/i);
  });
});

describe("run all public tests", () => {
  it("keeps the whole previous result set instead of the last single run", () => {
    const architecture = fixture("document-processing-4-workers");
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const first = evaluateScenarioTest(scenario, architecture, scenario.publicTests[0], 42);
    const second = evaluateScenarioTest(scenario, architecture, scenario.publicTests[1], 42);
    const fresh = scenario.publicTests.map((test) => evaluateScenarioTest(scenario, architecture, test, 42));
    const before = [first];
    const loopedPrevious = [first, second];
    const batched = mergePublicRun(before, fresh);
    expect(batched.previousResults).toEqual(before);
    expect(batched.previousResults).not.toEqual(loopedPrevious);
    expect(batched.results.map((result) => result.testId).sort()).toEqual(scenario.publicTests.map((test) => test.id).sort());
    expect(batched.activeResultId).toBeTruthy();
  });
});
