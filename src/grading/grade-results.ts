import type { Architecture } from "../domain/types";
import type { Scenario } from "../scenarios/types";
import { freshnessFor } from "../ui/workspace-evidence";
import { evaluateScenarioTest, isCurrentEngineEvidence, type TestOutcome } from "./evaluate";

export interface ResultEvidenceContext {
  scenarioId?: string | null;
  seed: number;
  architecture: Architecture;
  scenario: Scenario | null;
  evidenceKeys?: Record<string, string>;
}

/** True when main's evidence key or engine stamp no longer matches the saved result. */
export function resultIsStale(result: TestOutcome, context: ResultEvidenceContext): boolean {
  const scenarioId = context.scenarioId ?? context.scenario?.id ?? null;
  if (!context.scenario || !scenarioId) return true;
  if (result.seed !== undefined && result.seed !== context.seed) return true;
  return freshnessFor(
    result.testId,
    context.evidenceKeys ?? {},
    context.architecture,
    context.seed,
    scenarioId,
    result,
    context.scenario,
  ) !== "current";
}

export function selectPublicResultsForGrade(
  context: ResultEvidenceContext,
  scenario: Scenario,
  results: TestOutcome[],
): TestOutcome[] {
  return scenario.publicTests.map((test) => {
    const existing = results.find((result) => result.testId === test.id && result.visibility === "public");
    const current = Boolean(
      existing
      && isCurrentEngineEvidence(existing)
      && !resultIsStale(existing, { ...context, scenario, scenarioId: scenario.id }),
    );
    if (current && existing) return existing;
    return evaluateScenarioTest(scenario, context.architecture, test, context.seed);
  });
}
