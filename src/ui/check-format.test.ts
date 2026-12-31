import { describe, expect, it } from "vitest";
import { evaluateScenarioTest } from "../grading/evaluate";
import { getScenario } from "../scenarios/catalog";
import noBrowser from "../../docs/design/fixtures/monitoring-console-no-browser-ui.json";
import type { Architecture } from "../domain/types";
import { formatCheckLimit, formatCheckSummary, formatCheckValue } from "./check-format";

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
    expect(formatCheckSummary(mainThread!)).toBe("Main thread 180%, limit 90%");
    expect(formatCheckSummary(frames!)).toBe("Dropped frames 960, limit 40");
    expect(formatCheckValue(react!)).toBe("React application missing");
    expect(formatCheckLimit(react!)).not.toMatch(/one of:|constraint missing|react-app/);
    expect(formatCheckValue(mainThread!)).not.toMatch(/mainThreadUtilization|constraint missing|one of:/);
  });
});
