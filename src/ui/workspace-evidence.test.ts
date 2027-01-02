import { describe, expect, it } from "vitest";
import { createNode, emptyArchitecture } from "../domain/architecture";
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
  chartSeries,
  chartUsesSeconds,
  architectureForExplanation,
  describeOutcome,
  visibleCheckNote,
  evidenceFreshness,
  evidenceIdentity,
  freshnessFor,
  freshnessFromSavedResult,
  mergePublicRun,
  progressStep,
  publicTestsReady,
  requirementVerdict,
  restoreActiveResultId,
  selectedOutcome,
} from "./workspace-evidence";
import { cleanArchitectureLayout } from "../domain/layout";

function fixture(name: string): Architecture {
  const architecture = FIXTURES[name];
  if (!architecture) throw new Error(name);
  return architecture;
}

function campaignDesign(tokenBudget?: number): Architecture {
  const architecture = emptyArchitecture();
  const client = { ...createNode("client", { x: 40, y: 80 }), id: "client" };
  const harness = { ...createNode("agent-harness", { x: 260, y: 80 }), id: "harness" };
  const llm = { ...createNode("llm-provider", { x: 500, y: 80 }), id: "llm" };
  const tools = { ...createNode("tool-execution", { x: 500, y: 240 }), id: "tools" };
  if (tokenBudget !== undefined) harness.config.tokenBudget = tokenBudget;
  architecture.nodes.push(client, harness, llm, tools);
  architecture.edges.push(
    { id: "e1", source: "client", target: "harness", kind: "sync", label: "", boundary: "none" },
    { id: "e2", source: "harness", target: "llm", kind: "sync", label: "", boundary: "none" },
    { id: "e3", source: "harness", target: "tools", kind: "sync", label: "", boundary: "none" },
  );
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

  it("treats a matching replay as current after a missing session key, ignoring revision", () => {
    const architecture = fixture("document-processing-2-workers");
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const saved = publicOutcome("document-processing", architecture, "dp-peak").outcome;
    const key = evidenceIdentity(architecture, "dp-peak", 42);
    expect(evidenceFreshness(key, key)).toBe("current");
    expect(saved.simulation).not.toBeNull();
    expect(freshnessFromSavedResult({ ...saved, simulation: saved.simulation ? { ...saved.simulation, architectureRevision: 99 } : null }, scenario, architecture)).toBe("current");
    expect(freshnessFromSavedResult(saved, scenario, fixture("document-processing-4-workers"))).toBe("stale");
  });

  it("does not treat missing or foreign engine identity as current evidence", () => {
    const architecture = fixture("document-processing-2-workers");
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const saved = publicOutcome("document-processing", architecture, "dp-peak").outcome;
    if (!saved.simulation) throw new Error("simulation");
    const { engineVersion: _engineVersion, ...unstamped } = saved.simulation;
    expect(saved.simulation.engineVersion).toBe("graph-timestep-v3");
    expect(evidenceIdentity(architecture, "dp-peak", 42, scenario.id)).toContain("graph-timestep-v3");
    expect(evidenceIdentity(architecture, "dp-peak", 42, scenario.id)).not.toContain("coordinate-timestep-v1");
    expect(freshnessFromSavedResult({ ...saved, simulation: unstamped }, scenario, architecture)).toBe("stale");
    expect(freshnessFromSavedResult({
      ...saved,
      engineVersion: "coordinate-timestep-v1",
      simulation: saved.simulation ? { ...saved.simulation, engineVersion: "coordinate-timestep-v1" } : null,
    }, scenario, architecture)).toBe("stale");
    expect(freshnessFor("dp-peak", {}, architecture, 42, scenario.id, { ...saved, simulation: unstamped }, scenario)).toBe("stale");
  });

  it("keeps a matching session key stale when the saved result is legacy-stamped or unstamped", () => {
    const architecture = fixture("document-processing-2-workers");
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const saved = publicOutcome("document-processing", architecture, "dp-peak").outcome;
    const key = evidenceIdentity(architecture, "dp-peak", 42, scenario.id);
    const keys = { "dp-peak": key };
    if (!saved.simulation) throw new Error("simulation");
    const { engineVersion: _engineVersion, ...unstamped } = saved.simulation;
    expect(freshnessFor("dp-peak", keys, architecture, 42, scenario.id, saved, scenario)).toBe("current");
    expect(freshnessFor("dp-peak", keys, architecture, 42, scenario.id, {
      ...saved,
      engineVersion: "coordinate-timestep-v1",
      simulation: { ...saved.simulation, engineVersion: "coordinate-timestep-v1" },
    }, scenario)).toBe("stale");
    expect(freshnessFor("dp-peak", keys, architecture, 42, scenario.id, {
      ...saved,
      engineVersion: undefined,
      simulation: unstamped,
    }, scenario)).toBe("stale");
  });

  it("changes when two selector stores swap order, and the engine outcome changes with that order", () => {
    const scenario = getScenario("agent-monitor");
    if (!scenario) throw new Error("agent-monitor");
    const test = scenario.publicTests.find((item) => item.id === "fm-normal");
    if (!test) throw new Error("fm-normal");
    const browser = { ...createNode("browser-client", { x: 0, y: 0 }, "Browser"), id: "browser" };
    const app = { ...createNode("react-app", { x: 180, y: 0 }, "App"), id: "app" };
    const narrow = {
      ...createNode("selector-store", { x: 360, y: 0 }, "Narrow store"),
      id: "store-b",
      config: { ...createNode("selector-store", { x: 360, y: 0 }).config, subscribersPerEvent: 3, subscriptionMode: "selector" as const },
    };
    const wide = {
      ...createNode("selector-store", { x: 360, y: 40 }, "Wide store"),
      id: "store-a",
      config: { ...createNode("selector-store", { x: 360, y: 40 }).config, subscribersPerEvent: 800, subscriptionMode: "selector" as const },
    };
    const edges = [
      { id: "e1", source: "browser", target: "app", kind: "sync" as const, label: "", boundary: "none" as const },
      { id: "e2", source: "app", target: "store-b", kind: "sync" as const, label: "", boundary: "none" as const },
      { id: "e3", source: "app", target: "store-a", kind: "sync" as const, label: "", boundary: "none" as const },
    ];
    const forward: Architecture = { ...emptyArchitecture(), revision: 1, nodes: [browser, app, narrow, wide], edges };
    const reversed: Architecture = { ...forward, nodes: [browser, app, wide, narrow] };
    const forwardOutcome = evaluateScenarioTest(scenario, forward, test, 42);
    const reversedOutcome = evaluateScenarioTest(scenario, reversed, test, 42);
    expect(forwardOutcome.simulation).toBeNull();
    expect(reversedOutcome.simulation).toBeNull();
    expect(forwardOutcome.passed).toBe(false);
    expect(reversedOutcome.passed).toBe(false);
    expect(forwardOutcome.checks.some((check) => check.actual === "simulation unavailable")).toBe(true);
    expect(evidenceIdentity(forward, "fm-normal", 42, scenario.id)).not.toBe(evidenceIdentity(reversed, "fm-normal", 42, scenario.id));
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
      freshnessByTest: {},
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
      freshnessByTest: {},
    }).text).toBe("Not tested yet");

    const failed = requirementVerdict({
      requirementId: "dp-peak",
      publicTests: scenario.publicTests,
      results: [peak],
      freshnessByTest: { "dp-peak": "current" },
    });
    expect(failed.text.startsWith("Not met in Peak load.")).toBe(true);
    expect(failed.text).not.toMatch(/p95Ms|constraint missing|one of:/);
    expect(failed.tone).toBe("fail");

    const closeMiss = {
      ...peak,
      checks: peak.checks.map((check) => (
        check.actual.startsWith("p95Ms")
          ? { ...check, actual: "p95Ms = 2501", expected: "p95Ms <= 2500", passed: false }
          : { ...check, passed: true }
      )),
    };
    const closeVerdict = requirementVerdict({
      requirementId: closeMiss.checks.find((check) => check.actual.startsWith("p95Ms"))?.requirementId ?? "dp-peak",
      publicTests: scenario.publicTests,
      results: [closeMiss],
      freshnessByTest: { "dp-peak": "current" },
    });
    expect(closeVerdict.text).not.toContain("p95 2.5 s, limit 2.5 s");
    expect(closeVerdict.text).toMatch(/2\.501 s|2501 ms/);

    const passing = publicOutcome("document-processing", fixture("document-processing-4-workers"), "dp-peak").outcome;
    expect(requirementVerdict({
      requirementId: "dp-peak",
      publicTests: scenario.publicTests,
      results: [passing],
      freshnessByTest: { "dp-peak": "current" },
    }).text).toBe("Met in Peak load");

    expect(requirementVerdict({
      requirementId: "dp-peak",
      publicTests: scenario.publicTests,
      results: [{ ...peak, simulation: peak.simulation ? { ...peak.simulation, architectureRevision: 38 } : null }],
      freshnessByTest: { "dp-peak": "stale" },
    }).text).toContain("at rev 38");

    expect(requirementVerdict({
      requirementId: "dp-peak",
      publicTests: scenario.publicTests,
      results: [peak],
      freshnessByTest: { "dp-peak": "current" },
    }).text).not.toContain("at rev");
  });

  it("does not count a stale pass as currently met and names each covering revision", () => {
    const passing = publicOutcome("document-processing", fixture("document-processing-4-workers"), "dp-peak").outcome;
    const stale = requirementVerdict({
      requirementId: "dp-peak",
      publicTests: scenario.publicTests,
      results: [{ ...passing, simulation: passing.simulation ? { ...passing.simulation, architectureRevision: 12 } : null }],
      freshnessByTest: { "dp-peak": "stale" },
    });
    expect(stale.tone).not.toBe("met");
    expect(stale.text).toContain("at rev 12");

    const campaign = getScenario("campaign-generation");
    if (!campaign) throw new Error("campaign-generation");
    const covering = campaign.publicTests.filter((test) => (
      test.checks.some((check) => check.requirementId === "cg-generate")
      || test.architectureChecks.some((check) => check.requirementId === "cg-generate")
    ));
    expect(covering.length).toBeGreaterThan(1);
    const mixedResults = covering.map((test, index) => ({
      testId: test.id,
      name: test.name,
      visibility: "public" as const,
      passed: true,
      checks: test.checks.filter((check) => check.requirementId === "cg-generate").map((check) => ({
        label: check.label,
        passed: true,
        expected: "ok",
        actual: "ok",
        requirementId: check.requirementId,
        originLabel: null,
        consequence: "held",
      })),
      simulation: { architectureRevision: index === 0 ? 4 : 9 },
    }));
    const mixed = requirementVerdict({
      requirementId: "cg-generate",
      publicTests: campaign.publicTests,
      results: mixedResults as never,
      freshnessByTest: Object.fromEntries(covering.map((test, index) => [test.id, index === 0 ? "current" : "stale"])),
    });
    expect(mixed.tone).not.toBe("met");
    expect(mixed.text).toContain("at rev 9");
    expect(mixed.text).not.toContain("unverified");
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
    expect(progressStep({ nodeCount: 3, publicTests: scenario.publicTests, results: passing, freshness: "stale" })).toBe("Test");
  });
});

describe("describeOutcome", () => {
  it("names a saturated worker on the failing peak fixture and does not call throughput a maximum", () => {
    const { scenario, outcome } = publicOutcome("document-processing", fixture("document-processing-2-workers"), "dp-peak");
    const described = describeOutcome(outcome, scenario, false, fixture("document-processing-2-workers"));
    const saturated = outcome.simulation?.nodes.find((node) => node.health === "saturated");
    expect(outcome.passed).toBe(false);
    expect(saturated).toBeTruthy();
    expect(described.heading).toContain("Peak load");
    expect(described.body).toContain(saturated?.label ?? "saturated");
    expect(`${described.heading} ${described.body}`).not.toMatch(/max/i);
    expect(described.heading).not.toMatch(/fails at/i);
    const failed = outcome.checks.find((check) => !check.passed);
    expect(described.body).not.toContain(failed?.actual ?? "missing-actual");
    expect(described.body).not.toMatch(/p95Ms|constraint missing|one of:|Engine origin/);
    expect(described.body.startsWith(saturated?.label ?? "missing")).toBe(true);
  });

  it("leads a three-worker peak failure with the configured worker capacity", () => {
    const architecture = structuredClone(fixture("document-processing-2-workers"));
    const worker = architecture.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");
    worker.config.replicas = 3;
    worker.config.capacityPerReplica = 200;
    worker.config.maxConcurrency = 600;
    const { scenario, outcome } = publicOutcome("document-processing", architecture, "dp-peak");
    const described = describeOutcome(outcome, scenario, false, architecture);
    expect(outcome.passed).toBe(false);
    expect(described.body.startsWith(`${worker.label} can't keep up. It handles 600/s and 900/s arrive.`)).toBe(true);
    const origin = outcome.simulation?.nodes.find((node) => node.label === worker.label);
    expect(origin?.health).not.toBe("saturated");
    expect(origin?.queueDepth ?? 0).toBeGreaterThan(0);
    expect(described.body).toContain(`Work is waiting at ${worker.label}.`);
    expect(described.body).not.toMatch(/Engine origin/);
    const hidden = describeOutcome(outcome, scenario, true, architecture);
    expect(hidden.body).not.toMatch(/can't keep up|Engine origin|Work is waiting/);
    const failed = outcome.checks.find((check) => !check.passed);
    if (!failed) throw new Error("peak check");
    expect(visibleCheckNote(outcome, failed, scenario, architecture, false)).toMatch(/failure shows up/);
  });

  it("keeps the tested worker capacity after the design is edited", () => {
    const architecture = structuredClone(fixture("document-processing-2-workers"));
    const worker = architecture.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");
    worker.config.replicas = 4;
    worker.config.capacityPerReplica = 200;
    worker.config.maxConcurrency = 800;
    const { scenario, outcome } = publicOutcome("document-processing", architecture, "dp-peak");
    const edited = structuredClone(architecture);
    const editedWorker = edited.nodes.find((node) => node.type === "worker");
    if (!editedWorker) throw new Error("worker");
    editedWorker.config.replicas = 8;
    const described = describeOutcome(outcome, scenario, false, architectureForExplanation(edited, architecture, false));
    expect(outcome.passed).toBe(false);
    expect(described.body).toContain("It handles 800/s and 900/s arrive.");
    expect(described.body).not.toContain("1600/s");
    expect(describeOutcome(outcome, scenario, false, architectureForExplanation(edited, undefined, false)).body).not.toMatch(/handles \d+\/s/);
    const eight = publicOutcome("document-processing", edited, "dp-peak");
    expect(eight.outcome.passed).toBe(true);
  });

  it("does not blame a healthy LLM provider on campaign failures cg-f1 through cg-f6", () => {
    const campaign = getScenario("campaign-generation");
    if (!campaign) throw new Error("campaign-generation");
    const architecture = emptyArchitecture();
    const client = { ...createNode("client", { x: 0, y: 0 }), id: "client" };
    const harness = { ...createNode("agent-harness", { x: 200, y: 0 }), id: "harness" };
    const llm = { ...createNode("llm-provider", { x: 400, y: 0 }), id: "llm" };
    const tools = { ...createNode("tool-execution", { x: 600, y: 0 }), id: "tools" };
    architecture.nodes.push(client, harness, llm, tools);
    architecture.edges.push(
      { id: "e1", source: "client", target: "harness", kind: "sync", label: "", boundary: "none" },
      { id: "e2", source: "harness", target: "llm", kind: "sync", label: "", boundary: "none" },
      { id: "e3", source: "llm", target: "tools", kind: "sync", label: "", boundary: "none" },
    );
    for (const testId of ["cg-f1", "cg-f2", "cg-f3", "cg-f4", "cg-f5", "cg-f6"]) {
      const { outcome } = publicOutcome("campaign-generation", architecture, testId);
      const llmSample = outcome.simulation?.nodes.find((node) => node.label === "LLM provider");
      const described = describeOutcome(outcome, campaign, false, architecture);
      expect(outcome.passed, testId).toBe(false);
      expect(llmSample?.health, testId).toBe("healthy");
      expect(llmSample?.queueDepth, testId).toBe(0);
      expect(described.body, testId).not.toMatch(/LLM provider|where this failure starts/);
      expect(described.body, testId).not.toMatch(/is where this failure/);
    }
    const duplicate = describeOutcome(publicOutcome("campaign-generation", architecture, "cg-f3").outcome, campaign, false, architecture);
    expect(duplicate.body).toBe("The campaign was published twice.");
    for (const testId of ["cg-f1", "cg-f2", "cg-f3", "cg-f4", "cg-f5", "cg-f6"]) {
      const outcome = publicOutcome("campaign-generation", architecture, testId).outcome;
      const failed = outcome.checks.find((check) => !check.passed);
      if (!failed) throw new Error(`${testId} check`);
      expect(visibleCheckNote(outcome, failed, campaign, architecture, false), testId).toBeNull();
      const verdict = requirementVerdict({
        requirementId: failed.requirementId,
        publicTests: campaign.publicTests,
        results: [outcome],
        freshnessByTest: { [testId]: "current" },
      });
      const sentence = describeOutcome(outcome, campaign, false, architecture).body.split(". ")[0]?.replace(/\.$/, "") ?? "";
      expect(sentence.length, testId).toBeGreaterThan(0);
      expect(verdict.text, testId).toContain(sentence);
      expect(verdict.text, testId).not.toMatch(/Altered executions|limit 0|Duplicate publishes|Unauthorized executions/);
    }
  });

  it("leads a campaign budget failure with the measured finished runs", () => {
    const campaign = getScenario("campaign-generation");
    if (!campaign) throw new Error("campaign-generation");
    const architecture = campaignDesign();
    const normal = publicOutcome("campaign-generation", architecture, "cg-normal").outcome;
    const described = describeOutcome(normal, campaign, false, architecture);
    expect(normal.simulation?.notes).toContain("Token budget was exhausted, so additional agent runs were refused.");
    expect(normal.simulation?.nodes.every((node) => node.health !== "saturated" && node.health !== "unavailable")).toBe(true);
    expect(described.body.startsWith("The Agent harness ran out of tokens, so only about 11 of 80 runs finished. The components weren't overloaded.")).toBe(true);

    const raised = campaignDesign(140000);
    const raisedNormal = publicOutcome("campaign-generation", raised, "cg-normal").outcome;
    const raisedPeak = publicOutcome("campaign-generation", raised, "cg-peak").outcome;
    expect(raisedNormal.simulation?.notes ?? []).not.toContain("Token budget was exhausted, so additional agent runs were refused.");
    expect(describeOutcome(raisedNormal, campaign, false, raised).body).not.toMatch(/ran out of tokens|token budget ran out|weren't overloaded/i);
    expect(raisedPeak.simulation?.notes).toContain("Token budget was exhausted, so additional agent runs were refused.");
    expect(describeOutcome(raisedPeak, campaign, false, raised).body.startsWith("The Agent harness ran out of tokens, so only about 80 of 160 runs finished. The components weren't overloaded.")).toBe(true);

    const unlimited = campaignDesign(0);
    const unlimitedNormal = publicOutcome("campaign-generation", unlimited, "cg-normal").outcome;
    expect(unlimitedNormal.simulation?.notes ?? []).not.toContain("Token budget was exhausted, so additional agent runs were refused.");
    expect(describeOutcome(unlimitedNormal, campaign, false, unlimited).body).not.toMatch(/ran out of tokens|token budget ran out|weren't overloaded/i);

    const locked = describeOutcome(normal, campaign, true, architecture);
    expect(locked.body).not.toMatch(/ran out of tokens|weren't overloaded|The design is missing/i);
    expect(locked.body).toContain("RAG retriever or Memory store or Vector database missing");

    const duplicate = describeOutcome(publicOutcome("campaign-generation", architecture, "cg-f3").outcome, campaign, false, architecture);
    expect(duplicate.body).toBe("The campaign was published twice.");
    expect(duplicate.body).not.toMatch(/ran out of tokens|weren't overloaded/i);

    const tight = campaignDesign();
    const harness = tight.nodes.find((node) => node.id === "harness");
    if (!harness) throw new Error("harness");
    harness.config.replicas = 1;
    harness.config.capacityPerReplica = 1;
    harness.config.maxConcurrency = 1;
    const tightNormal = publicOutcome("campaign-generation", tight, "cg-normal").outcome;
    expect(tightNormal.simulation?.notes).toContain("Token budget was exhausted, so additional agent runs were refused.");
    expect(tightNormal.simulation?.nodes.some((node) => node.health === "saturated" || node.health === "unavailable")).toBe(true);
    const tightBody = describeOutcome(tightNormal, campaign, false, tight).body;
    expect(tightBody.startsWith("The Agent harness ran out of tokens, so only about ")).toBe(true);
    expect(tightBody).not.toContain("The components weren't overloaded.");
  });

  it("asks for a Client when the canvas has components but no traffic source", () => {
    const scenario = getScenario("campaign-generation");
    if (!scenario) throw new Error("campaign-generation");
    const architecture = emptyArchitecture();
    architecture.nodes.push(createNode("agent-harness", { x: 40, y: 40 }));
    const outcome = publicOutcome("campaign-generation", architecture, "cg-normal").outcome;
    expect(outcome.simulation).toBeNull();
    expect(outcome.passed).toBe(false);
    expect(describeOutcome(outcome, scenario, false, architecture)).toEqual({
      heading: "Add a Client so there is traffic to test.",
      body: "Add a Client so there is traffic to test.",
    });
    expect(describeOutcome(publicOutcome("campaign-generation", emptyArchitecture(), "cg-normal").outcome, scenario).heading).toBe("Nothing to test yet");
    expect(requirementVerdict({
      requirementId: "cg-generate",
      publicTests: scenario.publicTests,
      results: [outcome],
      freshnessByTest: { "cg-normal": "current" },
    })).toMatchObject({ text: "Not tested yet", tone: "neutral" });
  });

  it("leaves an empty run ungraded in the requirement list", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const outcome = publicOutcome("document-processing", emptyArchitecture(), "dp-peak").outcome;
    expect(outcome.simulation).toBeNull();
    expect(describeOutcome(outcome, scenario).heading).toBe("Nothing to test yet");
    expect(requirementVerdict({
      requirementId: "dp-peak",
      publicTests: scenario.publicTests,
      results: [outcome],
      freshnessByTest: { "dp-peak": "current" },
    })).toMatchObject({ text: "Not tested yet", tone: "neutral" });
  });

  it("keeps a 2501 ms failure distinguishable in the outcome summary", () => {
    const { scenario, outcome } = publicOutcome("document-processing", fixture("document-processing-4-workers"), "dp-peak");
    const p95Check = outcome.checks.find((check) => check.actual.startsWith("p95Ms"));
    if (!p95Check) throw new Error("p95 check");
    const failed = {
      ...outcome,
      passed: false,
      simulation: outcome.simulation ? { ...outcome.simulation, p95Ms: 2501 } : null,
      checks: [{ ...p95Check, actual: "p95Ms = 2501", expected: "p95Ms <= 2500", passed: false }],
    };
    const described = describeOutcome(failed, scenario);
    expect(described.body).not.toContain("p95 2.5 s, limit 2.5 s");
    expect(described.body).toMatch(/2\.501 s|2501 ms/);
  });

  it("does not claim every allOf type is absent when the check is only partly satisfied", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const outcome = publicOutcome("document-processing", fixture("document-processing-2-workers"), "dp-peak").outcome;
    const partial = {
      ...outcome,
      checks: [{
        label: "Needs a queue and a worker",
        passed: false,
        expected: "all of: message-queue, worker",
        actual: "constraint missing",
        requirementId: "dp-async",
        originLabel: null,
        consequence: "The simulation may still run, but this requirement is not structurally supported.",
      }],
    };
    const described = describeOutcome(partial, {
      ...scenario,
      publicTests: scenario.publicTests.map((test) => test.id === "dp-peak" ? {
        ...test,
        architectureChecks: [{ id: "partial", label: "Needs a queue and a worker", requirementId: "dp-async", allOfTypes: ["message-queue", "worker"] }],
      } : test),
    });
    expect(described.body).not.toContain("constraint missing");
    expect(described.body).not.toMatch(/one of:|all of:/);
    expect(described.body).toMatch(/Message queue|Background worker|missing/i);
  });

  it("does not blame a healthy node when the missing piece is the React application", () => {
    const { scenario, outcome } = publicOutcome("agent-monitor", fixture("monitoring-console-no-browser-ui"), "fm-normal");
    const described = describeOutcome(outcome, scenario);
    expect(outcome.passed).toBe(false);
    expect(outcome.simulation).toBeNull();
    expect(outcome.checks.some((check) => check.actual === "simulation unavailable")).toBe(true);
    expect(described.body).toMatch(/React application/);
    expect(described.body).not.toMatch(/0%|Dropped frames 0|throughput 0/i);
  });

  it("says recovery never happened when the standby check is missing", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const hidden = scenario.hiddenTests.find((test) => test.id === "dp-primary");
    if (!hidden) throw new Error("dp-primary");
    const outcome = evaluateScenarioTest(scenario, fixture("document-processing-no-standby"), hidden, 42);
    const described = describeOutcome(outcome, scenario);
    expect(outcome.simulation?.recoverySec).toBe(Number.POSITIVE_INFINITY);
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

describe("selected evidence", () => {
  it("does not fall back to another result when the selected public test has not run", () => {
    const architecture = fixture("document-processing-4-workers");
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const peak = evaluateScenarioTest(scenario, architecture, scenario.publicTests[1], 42);
    expect(selectedOutcome([peak], "dp-normal")).toBeUndefined();
    expect(selectedOutcome([peak], null)?.testId).toBe(peak.testId);
    expect(selectedOutcome([peak], peak.testId)?.testId).toBe(peak.testId);
  });

  it("restores an unrun public test selection from the scenario's permitted ids", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const architecture = fixture("document-processing-4-workers");
    const normal = evaluateScenarioTest(scenario, architecture, scenario.publicTests[0], 42);
    expect(restoreActiveResultId({
      savedId: "dp-peak",
      results: [normal],
      publicTestIds: scenario.publicTests.map((test) => test.id),
      hiddenTestIds: scenario.hiddenTests.map((test) => test.id),
      reportPresent: false,
    })).toBe("dp-peak");
    expect(selectedOutcome([normal], "dp-peak")).toBeUndefined();
  });

  it("drops an obsolete saved public test id and its fallback result", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const architecture = fixture("document-processing-4-workers");
    const normal = evaluateScenarioTest(scenario, architecture, scenario.publicTests[0], 42);
    const obsolete = { ...normal, testId: "dp-retired" };
    expect(restoreActiveResultId({
      savedId: "dp-retired",
      results: [normal, obsolete],
      publicTestIds: scenario.publicTests.map((test) => test.id),
      hiddenTestIds: scenario.hiddenTests.map((test) => test.id),
      reportPresent: false,
    })).toBe(normal.testId);
    expect(selectedOutcome([normal, obsolete], null, scenario.publicTests.map((test) => test.id))?.testId).toBe(normal.testId);
  });

  it("does not restore a hidden test selection before a report exists", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const architecture = fixture("document-processing-4-workers");
    const normal = evaluateScenarioTest(scenario, architecture, scenario.publicTests[0], 42);
    expect(restoreActiveResultId({
      savedId: scenario.hiddenTests[0]?.id,
      results: [normal],
      publicTestIds: scenario.publicTests.map((test) => test.id),
      hiddenTestIds: scenario.hiddenTests.map((test) => test.id),
      reportPresent: false,
    })).toBe(normal.testId);
  });
});

describe("clean up results", () => {
  it("does not change simulation results", () => {
    const architecture = fixture("document-processing-2-workers");
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const test = scenario.publicTests.find((item) => item.id === "dp-peak");
    if (!test) throw new Error("dp-peak");
    const before = evaluateScenarioTest(scenario, architecture, test, 42);
    const cleaned = cleanArchitectureLayout(architecture);
    const after = evaluateScenarioTest(scenario, cleaned, test, 42);
    expect(after.passed).toBe(before.passed);
    expect(after.simulation?.p95Ms).toBe(before.simulation?.p95Ms);
    expect(after.simulation?.throughput).toBe(before.simulation?.throughput);
    expect(after.checks).toEqual(before.checks);
    expect(publicTestsReady({
      publicTests: scenario.publicTests,
      results: scenario.publicTests.map((item) => evaluateScenarioTest(scenario, fixture("document-processing-4-workers"), item, 42)),
      freshnessByTest: Object.fromEntries(scenario.publicTests.map((item) => [item.id, "current"])),
    })).toBe(true);
  });
});

describe("chart values", () => {
  it("keeps an exact zero instead of raising it for the chart", () => {
    const series = chartSeries([{ t: 0, p95Ms: 0 }, { t: 1, p95Ms: 12.5 }], [{ t: 1, p95Ms: 0 }]);
    expect(series[0]?.p95Ms).toBe(0);
    expect(series[1]?.p95Ms).toBe(12.5);
    expect(series[1]?.previous).toBe(0);
  });

  it("switches the chart to seconds once a value reaches 1000 ms", () => {
    expect(chartUsesSeconds([931, 2500])).toBe(true);
    expect(chartUsesSeconds([931, 999])).toBe(false);
  });
});
