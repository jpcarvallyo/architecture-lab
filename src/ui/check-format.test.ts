import { describe, expect, it } from "vitest";
import { emptyArchitecture } from "../domain/architecture";
import { evaluateScenarioTest } from "../grading/evaluate";
import { getScenario } from "../scenarios/catalog";
import noBrowser from "../../docs/design/fixtures/monitoring-console-no-browser-ui.json";
import type { Architecture } from "../domain/types";
import type { CheckOutcome } from "../grading/evaluate";
import {
  formatCheckBrief,
  formatCheckLimit,
  formatCheckSummary,
  formatCheckValue,
  formatP95,
} from "./check-format";

function metricCheck(partial: Pick<CheckOutcome, "actual" | "expected" | "passed">): CheckOutcome {
  return {
    label: "metric",
    requirementId: "req",
    originLabel: null,
    consequence: "",
    ...partial,
  };
}

describe("check value formatter", () => {
  it("formats frontend metric checks without raw metric names", () => {
    const scenario = getScenario("agent-monitor");
    if (!scenario) throw new Error("agent-monitor");
    const test = scenario.publicTests.find((item) => item.id === "fm-normal");
    if (!test) throw new Error("fm-normal");
    const outcome = evaluateScenarioTest(scenario, noBrowser as Architecture, test, 42);
    const mainThread = outcome.checks.find((check) => check.label === "Main thread stays usable");
    const frames = outcome.checks.find((check) => check.label === "Dropped frames stay limited");
    const react = outcome.checks.find((check) => check.label === "A React application is present");
    expect(mainThread && frames && react).toBeTruthy();
    expect(outcome.passed).toBe(false);
    expect(outcome.simulation).toBeNull();
    expect(formatCheckSummary(mainThread!)).toBe("Main thread stays usable: simulation unavailable");
    expect(formatCheckSummary(frames!)).toBe("Dropped frames stay limited: simulation unavailable");
    expect(formatCheckValue(mainThread!)).toBe("Simulation unavailable");
    expect(formatCheckValue(frames!)).toBe("Simulation unavailable");
    expect(formatCheckValue(react!)).toBe("Missing");
    expect(formatCheckLimit(react!)).toBe("React application");
    expect(formatCheckSummary(react!)).toBe("React application missing");
    expect(formatCheckLimit(react!)).not.toMatch(/one of:|constraint missing|react-app/);
    expect(formatCheckValue(mainThread!)).not.toMatch(/mainThreadUtilization|constraint missing|one of:/);
  });

  it("names a missing component check without saying No", () => {
    const scenario = getScenario("campaign-generation");
    if (!scenario) throw new Error("campaign-generation");
    const test = scenario.publicTests.find((item) => item.id === "cg-normal");
    if (!test) throw new Error("cg-normal");
    const outcome = evaluateScenarioTest(scenario, emptyArchitecture(), test, 42);
    const retrieval = outcome.checks.find((check) => check.label === "Brand context is retrieved rather than assumed");
    const provider = outcome.checks.find((check) => check.label === "A model provider is on the generation path");
    if (!retrieval || !provider) throw new Error("component checks");
    expect(formatCheckValue(retrieval)).toBe("Missing");
    expect(formatCheckLimit(retrieval)).toBe("RAG retriever or Memory store or Vector database");
    expect(formatCheckBrief(retrieval)).toBe("The design is missing a RAG retriever, Memory store or Vector database.");
    expect(formatCheckSummary(retrieval)).toBe("RAG retriever or Memory store or Vector database missing");
    expect(formatCheckValue(provider)).toBe("Missing");
    expect(formatCheckLimit(provider)).toBe("LLM provider or Model router");
    expect(formatCheckBrief(provider)).toBe("The design is missing an LLM provider or Model router.");
  });

  it("reads >= as needs at least, and keeps limit for <=", () => {
    const throughput = metricCheck({
      actual: "throughput = 80",
      expected: "throughput >= 90",
      passed: false,
    });
    const errors = metricCheck({
      actual: "errorRate = 0.04",
      expected: "errorRate <= 0.03",
      passed: false,
    });
    expect(formatCheckSummary(throughput)).toBe("Throughput 80/s, needs at least 90/s");
    expect(formatCheckSummary(errors)).toBe("Error rate 4%, limit 3%");
    expect(formatCheckLimit(throughput)).toBe("at least 90/s");
    expect(formatCheckLimit(errors)).toBe("at most 3%");
  });

  it("shows one decimal when a percentage is not whole", () => {
    const check = metricCheck({
      actual: "errorRate = 0.032",
      expected: "errorRate <= 0.03",
      passed: false,
    });
    expect(formatCheckValue(check)).toBe("3.2%");
    expect(formatCheckLimit(check)).toBe("at most 3%");
    expect(formatCheckSummary(check)).toBe("Error rate 3.2%, limit 3%");
  });

  it("adds decimals when a failing percentage would otherwise look equal to its limit", () => {
    const check = metricCheck({
      actual: "errorRate = 0.0304",
      expected: "errorRate <= 0.03",
      passed: false,
    });
    expect(formatCheckValue(check)).not.toBe(formatCheckLimit(check).replace("at most ", ""));
    expect(formatCheckValue(check)).toBe("3.04%");
    expect(formatCheckSummary(check)).toBe("Error rate 3.04%, limit 3%");
  });

  it("shows p95 of 1,000 ms or more in seconds, and 60 s or more as minutes", () => {
    expect(formatP95(57)).toBe("57 ms");
    expect(formatP95(102.4)).toBe("102.4 ms");
    expect(formatP95(1000)).toBe("1 s");
    expect(formatP95(2500)).toBe("2.5 s");
    expect(formatP95(15933.1)).toBe("15.9 s");
    expect(formatP95(60_000)).toBe("1 min");
    expect(formatP95(105_000)).toBe("1 min 45 s");
    const check = metricCheck({
      actual: "p95Ms = 2500",
      expected: "p95Ms <= 2500",
      passed: false,
    });
    expect(formatCheckValue(check)).toBe("2.5 s");
    expect(formatCheckLimit(check)).toBe("at most 2.5 s");
    expect(formatCheckSummary(check)).toBe("p95 2.5 s, limit 2.5 s");
  });

  it("keeps a failing 2501 ms p95 distinct from a 2500 ms limit", () => {
    const check = metricCheck({
      actual: "p95Ms = 2501",
      expected: "p95Ms <= 2500",
      passed: false,
    });
    expect(formatP95(2501)).toBe("2.5 s");
    expect(formatP95(2501, 2500)).not.toBe(formatP95(2500));
    expect(formatCheckValue(check)).not.toBe(formatCheckLimit(check).replace("at most ", ""));
    expect(formatCheckSummary(check)).not.toBe("p95 2.5 s, limit 2.5 s");
    expect(formatCheckSummary(check)).toContain("limit 2.5 s");
    expect(formatCheckValue(check)).not.toBe("2.5 s");
  });

  it("does not round a remainder up to 60 seconds", () => {
    expect(formatP95(119_960)).not.toBe("1 min 60 s");
    expect(formatP95(119_960)).not.toContain("60 s");
    expect(formatP95(59_960)).not.toBe("60 s");
  });
});
