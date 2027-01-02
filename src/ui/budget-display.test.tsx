/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createNode, emptyArchitecture } from "../domain/architecture";
import type { Architecture } from "../domain/types";
import { evaluateScenarioTest } from "../grading/evaluate";
import type { GradeReport } from "../grading/grade";
import { getScenario } from "../scenarios/catalog";
import { useLabStore } from "../store/lab-store";
import { runOfflineAssistant } from "../ai/assistant";
import { EvidenceDock } from "./EvidenceDock";
import { InspectorPanel } from "./InspectorPanel";
import { ReportView } from "./ReportView";

afterEach(() => cleanup());

function campaignDesign(): Architecture {
  const architecture = emptyArchitecture();
  architecture.nodes.push(
    { ...createNode("client", { x: 40, y: 80 }), id: "client" },
    { ...createNode("agent-harness", { x: 260, y: 80 }), id: "harness" },
    { ...createNode("llm-provider", { x: 500, y: 80 }), id: "llm" },
    { ...createNode("tool-execution", { x: 500, y: 240 }), id: "tools" },
  );
  architecture.edges.push(
    { id: "e1", source: "client", target: "harness", kind: "sync", label: "", boundary: "none" },
    { id: "e2", source: "harness", target: "llm", kind: "sync", label: "", boundary: "none" },
    { id: "e3", source: "harness", target: "tools", kind: "sync", label: "", boundary: "none" },
  );
  return architecture;
}

function normalOutcome(architecture: Architecture) {
  const scenario = getScenario("campaign-generation");
  const test = scenario?.publicTests.find((item) => item.id === "cg-normal");
  if (!scenario || !test) throw new Error("cg-normal");
  return { scenario, outcome: evaluateScenarioTest(scenario, architecture, test, 42) };
}

function reportFor(outcome: ReturnType<typeof normalOutcome>["outcome"]): GradeReport {
  return {
    overall: 40,
    letter: "F",
    categories: {},
    publicResults: [outcome],
    hiddenResults: [],
    strengths: [],
    missing: [],
    unnecessary: [],
    unverified: [],
    costUsd: 0,
    seniorExplanation: "",
    followUp: [],
    assistanceNote: "",
    disclaimer: "",
  };
}

describe("token budget display", () => {
  it("shows the budget explanation in Evidence and hides it in a locked interview", () => {
    const architecture = campaignDesign();
    const { scenario, outcome } = normalOutcome(architecture);
    useLabStore.setState({
      architecture,
      testedArchitectures: { [outcome.testId]: architecture },
      results: [outcome],
      activeResultId: outcome.testId,
    });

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
    expect(screen.getByText(/The Agent harness ran out of tokens, so only about 11 of 80 runs finished\. The components weren't overloaded\./)).toBeTruthy();
    expect(screen.getByText(/The design is missing a RAG retriever, Memory store or Vector database\./)).toBeTruthy();
    expect(screen.getAllByText("Missing").length).toBeGreaterThan(0);
    expect(screen.getByText("LLM provider or Model router")).toBeTruthy();
    cleanup();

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
    expect(screen.queryByText(/ran out of tokens|weren't overloaded/i)).toBeNull();
  });

  it("shows the same budget explanation in the report", () => {
    const architecture = campaignDesign();
    const { outcome } = normalOutcome(architecture);
    useLabStore.setState({
      view: "report",
      scenarioId: "campaign-generation",
      architecture,
      testedArchitectures: { [outcome.testId]: architecture },
      report: reportFor(outcome),
      reviewUnlocked: true,
    });
    render(<ReportView />);
    expect(screen.getByTestId("report-view").textContent).toContain(
      "The Agent harness ran out of tokens, so only about 11 of 80 runs finished. The components weren't overloaded.",
    );
  });

  it("labels the token budget on every component that has the field", () => {
    const architecture = campaignDesign();
    architecture.nodes.push(
      { ...createNode("specialized-agent", { x: 260, y: 240 }), id: "specialist" },
      { ...createNode("token-budget", { x: 260, y: 360 }), id: "budget" },
    );
    for (const id of ["harness", "specialist", "budget"]) {
      const node = architecture.nodes.find((item) => item.id === id);
      if (!node) throw new Error(id);
      render(<InspectorPanel node={node} edge={null} sample={undefined} onClose={() => undefined} />);
      const field = screen.getByTestId(`prop-${id}-tokenBudget`).closest("label");
      expect(field?.textContent).toContain("Token budget (tokens per 10 s)");
      expect(field?.textContent).toContain("0 means no limit");
      cleanup();
    }
  });

  it("keeps the locked companion from naming the token budget", () => {
    const architecture = campaignDesign();
    const { scenario, outcome } = normalOutcome(architecture);
    const locked = runOfflineAssistant({
      message: "does this design make sense?",
      architecture,
      scenario,
      mode: "interview",
      reviewUnlocked: false,
      results: [outcome],
      testedArchitecture: architecture,
    });
    expect(locked.reply).not.toMatch(/ran out of tokens|weren't overloaded/i);
  });
});
