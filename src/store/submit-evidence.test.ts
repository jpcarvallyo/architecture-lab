import { describe, expect, it } from "vitest";
import type { Architecture } from "../domain/types";
import { evaluateScenarioTest } from "../grading/evaluate";
import { getScenario } from "../scenarios/catalog";
import { evidenceIdentity } from "../ui/workspace-evidence";
import fourWorkers from "../../docs/design/fixtures/document-processing-4-workers.json";
import { useLabStore } from "./lab-store";

describe("submission evidence", () => {
  it("reruns stale or unstamped public results before grading", async () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const architecture = fourWorkers as Architecture;
    const stale = scenario.publicTests.map((test) => {
      const outcome = evaluateScenarioTest(scenario, architecture, test, 42);
      if (!outcome.simulation) throw new Error("simulation");
      const { engineVersion: _engineVersion, ...simulation } = outcome.simulation;
      const { engineVersion: _outcomeEngine, ...rest } = outcome;
      return { ...rest, passed: true, simulation };
    });
    useLabStore.setState({
      view: "workspace",
      mode: "guided",
      scenarioId: scenario.id,
      architecture,
      seed: 42,
      results: stale,
      evidenceKeys: {},
      report: null,
      justification: {
        requirements: "Peak ingest stays within the latency budget.",
        constraints: "Writes need a durable store.",
        choices: "Four workers and a standby.",
        alternatives: "A larger single worker pool.",
        tradeoffs: "The standby adds idle cost.",
        evidence: "Public peak and failure runs.",
        reconsider: "Worker count if the queue grows.",
        unresolved: "Cross-region failover.",
      },
    });

    await useLabStore.getState().submit();
    const state = useLabStore.getState();
    expect(state.report).not.toBeNull();
    for (const test of scenario.publicTests) {
      const graded = state.results.find((result) => result.testId === test.id);
      const fresh = evaluateScenarioTest(scenario, architecture, test, 42);
      expect(graded?.engineVersion).toBe("graph-timestep-v3");
      expect(graded?.passed).toBe(fresh.passed);
      expect(graded?.simulation?.p95Ms).toBe(fresh.simulation?.p95Ms);
      expect(state.evidenceKeys[test.id]).toBe(evidenceIdentity(architecture, test.id, 42, scenario.id));
    }
  });
});
