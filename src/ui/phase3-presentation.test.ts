import { describe, expect, it } from "vitest";
import { evaluateScenarioTest } from "../grading/evaluate";
import { gradeAttempt, type Justification } from "../grading/grade";
import { getScenario } from "../scenarios/catalog";
import type { AttemptRecord } from "../persistence/db";
import twoWorkers from "../../docs/design/fixtures/document-processing-2-workers.json";
import fourWorkers from "../../docs/design/fixtures/document-processing-4-workers.json";
import type { Architecture } from "../domain/types";
import { describeOutcome } from "./workspace-evidence";
import {
  assessmentSentence,
  attemptObservations,
  interviewClock,
  interviewDiagnosisHidden,
  interviewSafeMetric,
  requirementEvidence,
  unansweredQuestions,
  unfinishedAttempt,
  visibleOutcome,
  visibleSelectedTestName,
} from "./phase3-presentation";

const emptyJustification = (): Justification => ({
  requirements: "",
  constraints: "",
  choices: "",
  alternatives: "",
  tradeoffs: "",
  evidence: "",
  reconsider: "",
  unresolved: "",
});

describe("interview presentation", () => {
  it("hides diagnosis only while the formal interview is locked", () => {
    expect(interviewDiagnosisHidden(true, false)).toBe(true);
    expect(interviewDiagnosisHidden(true, true)).toBe(false);
    expect(interviewDiagnosisHidden(false, false)).toBe(false);
  });

  it("counts down from startedAt and duration, then says time is up without changing lock state", () => {
    const startedAt = "2026-12-31T16:00:00.000Z";
    const start = Date.parse(startedAt);
    expect(interviewClock(startedAt, 60, start + 38 * 60_000 + 12_000)).toEqual({ label: "21:48 left", expired: false });
    expect(interviewClock(startedAt, 60, start + 60 * 60_000)).toEqual({ label: "Time is up", expired: true });
    expect(interviewClock(startedAt, 60, start + 61 * 60_000).expired).toBe(true);
  });

  it("keeps node metrics numeric while diagnosis is hidden", () => {
    expect(interviewSafeMetric({
      componentType: "worker",
      replicas: 2,
      health: "unavailable",
      utilization: 0,
      throughput: 12.5,
      queueDepth: 40,
    })).toBe("12.5/s");
    expect(interviewSafeMetric({
      componentType: "worker",
      replicas: 2,
      health: "saturated",
      utilization: 1.4,
      throughput: 500,
      queueDepth: 10,
    })).toBe("500/s");
  });

  it("hides bottleneck and origin text during a locked interview and restores it afterward", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("document-processing");
    const test = scenario.publicTests.find((item) => item.id === "dp-peak");
    if (!test) throw new Error("dp-peak");
    const outcome = evaluateScenarioTest(scenario, twoWorkers as Architecture, test, 42);
    const hidden = describeOutcome(outcome, scenario, true);
    const restored = describeOutcome(outcome, scenario, false, twoWorkers as Architecture);
    expect(outcome.passed).toBe(false);
    expect(`${hidden.heading} ${hidden.body}`).not.toMatch(/over capacity|Engine origin|can't keep up|fails at/i);
    expect(hidden.body).not.toMatch(/p95Ms|constraint missing|one of:|Engine origin/i);
    expect(hidden.body.length).toBeGreaterThan(0);
    expect(`${restored.heading} ${restored.body}`).toMatch(/over capacity|can't keep up/i);
    expect(`${restored.heading} ${restored.body}`).not.toMatch(/Engine origin/i);
  });
});

describe("hidden test isolation", () => {
  const scenario = getScenario("document-processing");
  if (!scenario) throw new Error("document-processing");

  it("does not name a hidden test before the report exists", () => {
    expect(visibleSelectedTestName("dp-primary", scenario, false)).toBeNull();
    expect(visibleSelectedTestName("dp-peak", scenario, false)).toBe("Peak load");
    expect(visibleSelectedTestName("dp-primary", scenario, true)).toBe(scenario.hiddenTests.find((test) => test.id === "dp-primary")?.name ?? null);
  });

  it("drops a hidden outcome until the report exists", () => {
    const hidden = { testId: "dp-primary", visibility: "hidden" as const };
    expect(visibleOutcome(hidden, false)).toBeUndefined();
    expect(visibleOutcome(hidden, true)).toEqual(hidden);
  });
});

describe("assessment presentation", () => {
  const scenario = getScenario("document-processing");
  if (!scenario) throw new Error("document-processing");
  const architecture = fourWorkers as Architecture;
  const publicResults = scenario.publicTests.map((test) => evaluateScenarioTest(scenario, architecture, test, 42));
  const report = gradeAttempt({
    scenario,
    architecture,
    justification: emptyJustification(),
    publicResults,
    userMutations: 4,
    assistantMutations: 0,
    seed: 42,
    assistance: "independent",
    mode: "interview",
  });

  it("summarizes actual pass and fail names and keeps grader scores", () => {
    const sentence = assessmentSentence(report);
    for (const result of [...report.publicResults, ...report.hiddenResults]) {
      expect(sentence).toContain(result.name);
    }
    expect(report.overall).toBeGreaterThan(0);
    const rows = requirementEvidence(scenario, report);
    expect(rows).toHaveLength(scenario.requirements.length);
    expect(rows.some((row) => row.hiddenText !== "None" || row.publicText !== "None")).toBe(true);
  });

  it("lists blank justification questions and does not invent answers", () => {
    expect(unansweredQuestions(emptyJustification())).toHaveLength(8);
    expect(unansweredQuestions({ ...emptyJustification(), requirements: "Uploads must be accepted quickly." })).toHaveLength(7);
  });
});

describe("home presentation", () => {
  it("resumes only an unfinished attempt and summarizes saved reports", () => {
    const open = attempt({ id: "open", completedAt: null, abandonedAt: null, updatedAt: "2026-12-31T12:00:00.000Z" });
    const done = attempt({
      id: "done",
      completedAt: "2026-12-31T13:00:00.000Z",
      updatedAt: "2026-12-31T13:00:00.000Z",
      report: {
        overall: 72,
        letter: "C",
        categories: {},
        publicResults: [],
        hiddenResults: [],
        strengths: [],
        missing: ["Peak load: Peak p95"],
        unnecessary: [],
        unverified: [],
        costUsd: 1,
        seniorExplanation: "",
        followUp: [],
        assistanceNote: "Assisted practice.",
        disclaimer: "",
      },
      assistance: "assisted",
    });
    expect(unfinishedAttempt([done, open])?.id).toBe("open");
    expect(attemptObservations([done])[0]).toContain("score 72");
    expect(attemptObservations([done])[0]).toContain("Peak load: Peak p95");
    expect(attemptObservations([open])).toEqual([]);
  });

  it("classifies saved attempts from assistance metadata or a reliable report note", () => {
    const report = {
      overall: 80,
      letter: "B",
      categories: {},
      publicResults: [],
      hiddenResults: [],
      strengths: [],
      missing: ["Peak load: Peak p95"],
      unnecessary: [],
      unverified: [],
      costUsd: 1,
      seniorExplanation: "",
      followUp: [],
      assistanceNote: "This score is an independent assessment. The formal interview companion did not supply design recommendations.",
      disclaimer: "",
    };
    const independent = attempt({
      id: "independent",
      mode: "interview",
      assistance: "independent",
      completedAt: "2026-12-31T13:00:00.000Z",
      report,
    });
    const assisted = attempt({
      id: "assisted",
      assistance: "assisted",
      completedAt: "2026-12-31T13:00:00.000Z",
      report: { ...report, overall: 64, assistanceNote: "Assisted practice. Design-decision credit reflects changes the candidate made directly or explicitly requested." },
    });
    const missingIndependent = attempt({
      id: "missing-independent",
      mode: "interview",
      completedAt: "2026-12-31T13:00:00.000Z",
      report,
    });
    const missingUnknown = attempt({
      id: "missing-unknown",
      mode: "interview",
      completedAt: "2026-12-31T13:00:00.000Z",
      report: { ...report, assistanceNote: "" },
    });
    expect(attemptObservations([independent])[0]).toBe("document-processing: score 80, Independent assessment. Peak load: Peak p95");
    expect(attemptObservations([assisted])[0]).toBe("document-processing: score 64, Assisted practice. Peak load: Peak p95");
    expect(attemptObservations([missingIndependent])[0]).toBe("document-processing: score 80, Independent assessment. Peak load: Peak p95");
    expect(attemptObservations([missingUnknown])[0]).toBe("document-processing: score 80. Peak load: Peak p95");
    expect(attemptObservations([missingUnknown])[0]).not.toContain("Assisted practice");
  });
});

function attempt(patch: Partial<AttemptRecord> & Pick<AttemptRecord, "id">): AttemptRecord {
  return {
    scenarioId: "document-processing",
    mode: "guided",
    startedAt: "2026-12-31T11:00:00.000Z",
    updatedAt: "2026-12-31T11:00:00.000Z",
    architecture: fourWorkers as Architecture,
    revisions: [],
    conversation: [],
    results: [],
    justification: null,
    report: null,
    userMutations: 0,
    assistantMutations: 0,
    completedAt: null,
    bestScore: null,
    ...patch,
  };
}
