import { createId } from "../domain/ids";
import type { Architecture } from "../domain/types";
import type { Scenario, ScenarioTest } from "../scenarios/types";
import { evaluateScenarioTest, type TestOutcome } from "./evaluate";

export interface ResultIdentityContext {
  scenarioId?: string | null;
  seed: number;
  architecture: Architecture;
  stateGeneration: number;
  scenario: Scenario | null;
}

export function architectureSnapshotHash(architecture: Architecture): string {
  const nodes = architecture.nodes.map((node) => ({
    id: node.id,
    type: node.type,
    label: node.label,
    config: node.config,
    position: node.position,
    groupId: node.groupId,
    trustZone: node.trustZone,
    tenantScope: node.tenantScope,
    dataOwner: node.dataOwner,
  }));
  const edges = architecture.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    kind: edge.kind,
    label: edge.label,
    boundary: edge.boundary,
  }));
  const groups = architecture.groups.map((group) => ({
    id: group.id,
    label: group.label,
    nodeIds: [...group.nodeIds],
  }));
  return JSON.stringify({ nodes, edges, groups });
}

export function testConfigIdentity(scenario: Scenario, test: ScenarioTest): string {
  return JSON.stringify({
    scenarioId: scenario.id,
    track: scenario.track,
    baseWorkload: scenario.baseWorkload,
    effectiveWorkload: { ...scenario.baseWorkload, ...test.workload },
    id: test.id,
    visibility: test.visibility,
    workload: test.workload,
    fault: test.fault,
    checks: test.checks,
    architectureChecks: test.architectureChecks,
  });
}

export function bindTestOutcome(
  outcome: TestOutcome,
  input: {
    scenario: Scenario;
    test: ScenarioTest;
    architecture: Architecture;
    seed: number;
    stateGeneration: number;
  },
): TestOutcome {
  return {
    ...outcome,
    resultId: outcome.resultId ?? createId("result"),
    scenarioId: input.scenario.id,
    testConfigId: testConfigIdentity(input.scenario, input.test),
    seed: input.seed,
    snapshotHash: architectureSnapshotHash(input.architecture),
    revision: input.architecture.revision,
    stateGeneration: input.stateGeneration,
  };
}

export function findScenarioTest(scenario: Scenario, testId: string): ScenarioTest | undefined {
  return [...scenario.publicTests, ...scenario.hiddenTests].find((test) => test.id === testId);
}

export function resultIsStale(result: TestOutcome, context: ResultIdentityContext): boolean {
  const scenarioId = context.scenarioId ?? context.scenario?.id ?? null;
  if (!context.scenario || !scenarioId) return true;
  if (!result.snapshotHash || !result.scenarioId || result.seed === undefined || !result.testConfigId) return true;
  if (result.scenarioId !== scenarioId || result.seed !== context.seed) return true;
  if (result.snapshotHash !== architectureSnapshotHash(context.architecture)) return true;
  const test = findScenarioTest(context.scenario, result.testId);
  if (!test) return true;
  return result.testConfigId !== testConfigIdentity(context.scenario, test);
}

export function evaluateBoundTest(
  scenario: Scenario,
  architecture: Architecture,
  test: ScenarioTest,
  seed: number,
  stateGeneration: number,
): TestOutcome {
  return bindTestOutcome(evaluateScenarioTest(scenario, architecture, test, seed), {
    scenario,
    test,
    architecture,
    seed,
    stateGeneration,
  });
}

export function selectPublicResultsForGrade(
  context: ResultIdentityContext,
  scenario: Scenario,
  results: TestOutcome[],
): TestOutcome[] {
  return scenario.publicTests.map((test) => {
    const existing = results.find((result) => result.testId === test.id);
    if (existing && !resultIsStale(existing, { ...context, scenario, scenarioId: context.scenarioId ?? scenario.id })) {
      return existing;
    }
    return evaluateBoundTest(scenario, context.architecture, test, context.seed, context.stateGeneration);
  });
}
