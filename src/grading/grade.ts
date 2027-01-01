import type { Architecture } from "../domain/types";
import type { Scenario } from "../scenarios/types";
import { evaluateScenarioTest, type TestOutcome } from "./evaluate";

export interface Justification {
  requirements: string;
  constraints: string;
  choices: string;
  alternatives: string;
  tradeoffs: string;
  evidence: string;
  reconsider: string;
  unresolved: string;
}

export interface GradeReport {
  overall: number;
  letter: string;
  categories: Record<string, number>;
  publicResults: TestOutcome[];
  hiddenResults: TestOutcome[];
  strengths: string[];
  missing: string[];
  unnecessary: string[];
  unverified: string[];
  costUsd: number;
  seniorExplanation: string;
  followUp: string[];
  assistanceNote: string;
  disclaimer: string;
}

function filled(value: string): boolean {
  return value.trim().length >= 40;
}

function letterFor(score: number): string {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

export function gradeAttempt(input: {
  scenario: Scenario;
  architecture: Architecture;
  justification: Justification;
  publicResults: TestOutcome[];
  userMutations: number;
  assistantMutations: number;
  seed: number;
  assistance?: "independent" | "assisted";
  mode?: string;
}): GradeReport {
  const hiddenResults = input.scenario.hiddenTests.map((test) =>
    evaluateScenarioTest(input.scenario, input.architecture, test, input.seed),
  );
  const publicPass = input.publicResults.filter((result) => result.passed).length;
  const hiddenPass = hiddenResults.filter((result) => result.passed).length;
  const publicRatio = input.scenario.publicTests.length === 0 ? 0 : publicPass / input.scenario.publicTests.length;
  const hiddenRatio = input.scenario.hiddenTests.length === 0 ? 1 : hiddenPass / input.scenario.hiddenTests.length;

  const justificationFields = Object.values(input.justification);
  const justificationRatio = justificationFields.filter(filled).length / justificationFields.length;
  const directedShare =
    input.userMutations + input.assistantMutations === 0
      ? 0
      : input.userMutations / (input.userMutations + input.assistantMutations);

  const categories = {
    "Requirements and customer understanding": Math.round(justificationRatio * 100),
    "Architecture and design decisions": Math.round((0.45 * directedShare + 0.55 * Math.min(1, input.architecture.nodes.length / 6)) * 100),
    "Scalability and performance": Math.round(publicRatio * 100),
    "Reliability and failure recovery": Math.round(hiddenRatio * 100),
    "Security and correctness": Math.round(hiddenRatio * 100),
    "Testing and verification": Math.round(Math.min(1, input.publicResults.length / Math.max(1, input.scenario.publicTests.length)) * 100),
    "Communication and trade-offs": Math.round(((filled(input.justification.tradeoffs) ? 0.6 : 0.2) + (filled(input.justification.evidence) ? 0.4 : 0)) * 100),
  };

  const weights: Record<string, number> = {
    "Requirements and customer understanding": 0.15,
    "Architecture and design decisions": 0.2,
    "Scalability and performance": 0.15,
    "Reliability and failure recovery": 0.15,
    "Security and correctness": 0.1,
    "Testing and verification": 0.15,
    "Communication and trade-offs": 0.1,
  };
  const overall = Math.round(
    Object.entries(categories).reduce((sum, [name, score]) => sum + score * (weights[name] ?? 0), 0),
  );

  const failed = [...input.publicResults, ...hiddenResults].filter((result) => !result.passed);
  const costUsd = [...input.publicResults, ...hiddenResults].reduce((sum, result) => sum + (result.simulation?.estimatedCostUsd ?? 0), 0);

  return {
    overall,
    letter: letterFor(overall),
    categories,
    publicResults: input.publicResults,
    hiddenResults,
    strengths: input.publicResults.filter((result) => result.passed).map((result) => `Passed ${result.name}.`),
    missing: failed.flatMap((result) => result.checks.filter((check) => !check.passed).map((check) => `${result.name}: ${check.label}`)),
    unnecessary: input.architecture.nodes.length > 18 ? ["The graph is large enough that each extra component needs a stated reason."] : [],
    unverified: input.publicResults.length < input.scenario.publicTests.length ? ["Not every public test was run before submission."] : [],
    costUsd: Number(costUsd.toFixed(4)),
    seniorExplanation: input.scenario.referenceOutline.join(" "),
    followUp: input.scenario.hints,
    assistanceNote:
      input.assistance === "independent" && input.mode === "interview"
        ? "This score is an independent assessment. The formal interview companion did not supply design recommendations."
        : input.assistantMutations > input.userMutations
          ? "Assisted practice. Most architecture changes came from the assistant. Design-decision credit is reduced because the candidate did not direct those changes."
          : "Assisted practice. Design-decision credit reflects changes the candidate made directly or explicitly requested.",
    disclaimer:
      "Scores combine deterministic simulation checks with a completeness review of the written justification. They are practice feedback, not a hiring prediction.",
  };
}
