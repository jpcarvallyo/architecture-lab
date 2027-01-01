/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createNode, emptyArchitecture } from "../domain/architecture";
import { evaluateScenarioTest } from "../grading/evaluate";
import { getScenario } from "../scenarios/catalog";
import { buildCompanionContext, simulationEvidenceReply } from "../ai/policy";
import { runOfflineAssistant } from "../ai/assistant";
import { EvidenceDock } from "./EvidenceDock";
import { describeOutcome } from "./workspace-evidence";

afterEach(() => cleanup());

function unavailableOutcome() {
  const scenario = getScenario("document-processing");
  const test = scenario?.publicTests.find((item) => item.id === "dp-peak");
  if (!scenario || !test) throw new Error("dp-peak");
  const architecture = emptyArchitecture();
  architecture.nodes.push({ ...createNode("client", { x: 0, y: 0 }, "Client"), id: "client-1" });
  const outcome = evaluateScenarioTest(scenario, architecture, test, 42);
  return { scenario, outcome };
}

describe("locked interview diagnostics", () => {
  it("keeps pass or fail, checks, and simulation-unavailable status while hiding diagnostic detail", () => {
    const { scenario, outcome } = unavailableOutcome();
    const detail = (outcome.diagnostics ?? []).map((item) => item.message).join(" ");
    expect(outcome.simulation).toBeNull();
    expect(detail).toMatch(/no successor/i);
    expect(outcome.checks.some((check) => check.actual === "simulation unavailable")).toBe(true);

    render(
      <EvidenceDock
        scenario={scenario}
        active={outcome}
        previous={undefined}
        selectedTestId={outcome.testId}
        freshness="current"
        evidenceStale={false}
        diagnosisHidden
        justificationOpen={false}
        onJustificationOpen={() => undefined}
        onRequestSubmit={() => undefined}
        submitReady={false}
      />,
    );

    expect(screen.getByTestId("test-outcome").textContent).toMatch(/Failed/);
    expect(screen.getByTestId("simulation-diagnostics").textContent).toBe("The graph could not be simulated.");
    expect(screen.getByTestId("simulation-diagnostics").textContent).not.toMatch(/no successor/i);
    expect(screen.getAllByText("Simulation unavailable").length).toBeGreaterThan(0);
    expect(screen.getByText("Peak p95")).toBeTruthy();
    expect(describeOutcome(outcome, scenario, true).body).toBe("The graph could not be simulated.");
  });

  it("restores diagnostic detail when diagnosis is visible", () => {
    const { scenario, outcome } = unavailableOutcome();
    render(
      <EvidenceDock
        scenario={scenario}
        active={outcome}
        previous={undefined}
        selectedTestId={outcome.testId}
        freshness="current"
        evidenceStale={false}
        diagnosisHidden={false}
        justificationOpen={false}
        onJustificationOpen={() => undefined}
        onRequestSubmit={() => undefined}
        submitReady={false}
      />,
    );
    expect(screen.getByTestId("simulation-diagnostics").textContent).toMatch(/no successor/i);
    expect(describeOutcome(outcome, scenario, false).body).toMatch(/no successor/i);
  });

  it("hides diagnostic detail from locked companion evidence and restores it after review", () => {
    const { scenario, outcome } = unavailableOutcome();
    const locked = runOfflineAssistant({
      message: "What did the simulation show?",
      architecture: emptyArchitecture(),
      scenario,
      mode: "interview",
      reviewUnlocked: false,
      results: [outcome],
    });
    expect(locked.reply).toMatch(/could not be simulated/i);
    expect(locked.reply).not.toMatch(/no successor/i);
    expect(locked.reply).toMatch(/Failed checks:/);

    const guided = runOfflineAssistant({
      message: "What did the simulation show?",
      architecture: emptyArchitecture(),
      scenario,
      mode: "guided",
      reviewUnlocked: false,
      results: [outcome],
    });
    expect(guided.reply).toMatch(/no successor/i);

    const reviewed = runOfflineAssistant({
      message: "What did the simulation show?",
      architecture: emptyArchitecture(),
      scenario,
      mode: "interview",
      reviewUnlocked: true,
      results: [outcome],
    });
    expect(reviewed.reply).toMatch(/no successor/i);

    const context = buildCompanionContext({
      mode: "interview",
      reviewUnlocked: false,
      scenario,
      architecture: emptyArchitecture(),
      recentDecisions: [],
      results: [outcome],
    });
    expect(context.simulation[0]?.diagnostic).toBe("The graph could not be simulated.");
    expect(JSON.stringify(context)).not.toMatch(/no successor/i);

    const openContext = buildCompanionContext({
      mode: "guided",
      reviewUnlocked: false,
      scenario,
      architecture: emptyArchitecture(),
      recentDecisions: [],
      results: [outcome],
    });
    expect(openContext.simulation[0]?.diagnostic).toMatch(/no successor/i);

    expect(simulationEvidenceReply({
      name: outcome.name,
      passed: outcome.passed,
      throughput: null,
      p95Ms: null,
      errorRate: null,
      diagnostic: "The graph could not be simulated.",
      failedChecks: outcome.checks.filter((check) => !check.passed).map((check) => check.label),
    })).toMatch(/simulation unavailable|could not be simulated/);
  });
});
