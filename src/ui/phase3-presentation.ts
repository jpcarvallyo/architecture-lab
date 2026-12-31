import type { Justification, GradeReport } from "../grading/grade";
import type { TestOutcome } from "../grading/evaluate";
import type { AttemptRecord } from "../persistence/db";
import type { Scenario } from "../scenarios/types";
import type { InterviewMode } from "../domain/types";
import {
  formatObservedRate,
  formatWaiting,
  isQueueType,
  nodeMetric,
  type NodeMetricInput,
} from "./node-display";

export const HIDE_DIAGNOSIS_IN_INTERVIEW = true;

export const JUSTIFICATION_QUESTIONS = [
  ["requirements", "What were the most important requirements?"],
  ["constraints", "What constraints drove your architecture?"],
  ["choices", "Why did you choose these components?"],
  ["alternatives", "What alternatives did you consider?"],
  ["tradeoffs", "What trade-offs did you accept?"],
  ["evidence", "What evidence demonstrates that the design works?"],
  ["reconsider", "What would cause you to reconsider your design?"],
  ["unresolved", "What remains unresolved?"],
] as const;

export const MODE_GUIDE: Record<InterviewMode, { title: string; detail: string; start: string; companion: string; score: string }> = {
  guided: {
    title: "Guided",
    detail: "Hints are on hand and the companion explains each step.",
    start: "An empty canvas and the brief",
    companion: "Explains each step",
    score: "Assisted practice",
  },
  tutor: {
    title: "Tutor",
    detail: "It asks first, and recommends when you ask or stay stuck.",
    start: "An empty canvas and the brief",
    companion: "Questions first, then proposes changes",
    score: "Assisted practice",
  },
  drill: {
    title: "Drill",
    detail: "A working-looking design with hidden weaknesses to find.",
    start: "A flawed starting design",
    companion: "Explains each step",
    score: "Assisted practice",
  },
  sandbox: {
    title: "Sandbox",
    detail: "No brief and no required design. Build anything.",
    start: "An empty canvas",
    companion: "Available if you ask",
    score: "Not scored",
  },
  interview: {
    title: "Interview",
    detail: "Locked and timed. No design advice until you submit.",
    start: "An empty canvas and the brief",
    companion: "Clarifies the brief only",
    score: "Independent assessment",
  },
};

export const SCORE_GROUPS = [
  {
    title: "From simulation tests",
    categories: ["Scalability and performance", "Reliability and failure recovery", "Security and correctness", "Testing and verification"],
  },
  {
    title: "From your changes to the design",
    categories: ["Architecture and design decisions"],
  },
  {
    title: "From how much you wrote, not how good it is",
    categories: ["Requirements and customer understanding", "Communication and trade-offs"],
  },
] as const;

export function interviewDiagnosisHidden(interviewLocked: boolean, reviewUnlocked: boolean): boolean {
  return HIDE_DIAGNOSIS_IN_INTERVIEW && interviewLocked && !reviewUnlocked;
}

export function interviewSafeMetric(input: NodeMetricInput): string {
  if (input.health === "unavailable") {
    if (isQueueType(input.componentType)) {
      if (input.queueDepth === null) return `${input.replicas} ${input.replicas === 1 ? "replica" : "replicas"}`;
      return formatWaiting(input.queueDepth);
    }
    if (input.throughput === null) return `${input.replicas} ${input.replicas === 1 ? "replica" : "replicas"}`;
    return formatObservedRate(input.throughput);
  }
  return nodeMetric(input);
}

export function interviewClock(startedAt: string | null, durationMin: number, nowMs: number): { label: string; expired: boolean } {
  if (!startedAt || !Number.isFinite(durationMin)) return { label: "", expired: false };
  const started = Date.parse(startedAt);
  if (!Number.isFinite(started)) return { label: "", expired: false };
  const leftMs = started + durationMin * 60_000 - nowMs;
  if (leftMs <= 0) return { label: "Time is up", expired: true };
  const totalSec = Math.ceil(leftMs / 1000);
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return { label: `${minutes}:${String(seconds).padStart(2, "0")} left`, expired: false };
}

export function visibleSelectedTestName(
  testId: string | null,
  scenario: Scenario | null,
  reportPresent: boolean,
): string | null {
  if (!testId || !scenario) return null;
  const visible = scenario.publicTests.find((test) => test.id === testId);
  if (visible) return visible.name;
  if (!reportPresent) return null;
  return scenario.hiddenTests.find((test) => test.id === testId)?.name ?? null;
}

export function visibleOutcome<T extends { testId: string; visibility: "public" | "hidden" }>(
  outcome: T | undefined,
  reportPresent: boolean,
): T | undefined {
  if (!outcome) return undefined;
  if (outcome.visibility === "hidden" && !reportPresent) return undefined;
  return outcome;
}

export function assessmentSentence(report: GradeReport): string {
  const results = [...report.publicResults, ...report.hiddenResults];
  if (results.length === 0) return "No evaluated tests are available for this attempt.";
  const held = results.filter((result) => result.passed).map((result) => result.name);
  const broke = results.filter((result) => !result.passed).map((result) => result.name);
  if (broke.length === 0) return `${held.join(", ")} held.`;
  if (held.length === 0) return `${broke.join(", ")} did not hold.`;
  return `${held.join(", ")} held. ${broke.join(", ")} did not hold.`;
}

export function requirementEvidence(scenario: Scenario, report: GradeReport): Array<{
  requirement: string;
  publicText: string;
  hiddenText: string;
  met: boolean;
  result: string;
}> {
  return scenario.requirements.map((requirement) => {
    const publicBits = evidenceBits(requirement.id, report.publicResults);
    const hiddenBits = evidenceBits(requirement.id, report.hiddenResults);
    const covering = [...publicBits, ...hiddenBits];
    return {
      requirement: requirement.text,
      publicText: publicBits.length ? publicBits.map((bit) => bit.text).join(" ") : "None",
      hiddenText: hiddenBits.length ? hiddenBits.map((bit) => bit.text).join(" ") : "None",
      met: covering.length > 0 && covering.every((bit) => bit.passed),
      result: covering.length === 0 ? "No evaluated check" : covering.every((bit) => bit.passed) ? "Met" : "Not met",
    };
  });
}

function evidenceBits(requirementId: string, results: TestOutcome[]): Array<{ text: string; passed: boolean }> {
  return results.flatMap((result) => result.checks
    .filter((check) => check.requirementId === requirementId)
    .map((check) => ({
      text: `${result.name}: ${check.label}, expected ${check.expected}, actual ${check.actual}.`,
      passed: check.passed,
    })));
}

export function unansweredQuestions(justification: Justification | null): string[] {
  if (!justification) return [];
  return JUSTIFICATION_QUESTIONS
    .filter(([key]) => justification[key].trim().length === 0)
    .map(([, question]) => question);
}

export function unfinishedAttempt(attempts: AttemptRecord[]): AttemptRecord | null {
  return attempts
    .filter((attempt) => !attempt.completedAt && !attempt.abandonedAt)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0] ?? null;
}

export function savedAssessmentLabel(attempt: AttemptRecord): string | null {
  if (attempt.assistance === "independent") return "Independent assessment";
  if (attempt.assistance === "assisted") return "Assisted practice";
  const note = attempt.report?.assistanceNote ?? "";
  if (/independent assessment/i.test(note)) return "Independent assessment";
  if (/assisted practice/i.test(note)) return "Assisted practice";
  return null;
}

export function attemptObservations(attempts: AttemptRecord[]): string[] {
  return attempts
    .filter((attempt) => attempt.report)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .flatMap((attempt) => {
      const report = attempt.report;
      if (!report) return [];
      const missed = report.missing[0];
      const label = savedAssessmentLabel(attempt);
      const classification = label ? `, ${label}` : "";
      return [`${attempt.scenarioId}: score ${report.overall}${classification}${missed ? `. ${missed}` : "."}`];
    })
    .slice(0, 3);
}
