import type { Architecture } from "../domain/types";
import { ACTIVE_ENGINE_VERSION } from "../grading/active-engine";
import { evaluateScenarioTest, isCurrentEngineEvidence, outcomeEngineVersion, type CheckOutcome, type TestOutcome } from "../grading/evaluate";
import type { Scenario, ScenarioTest } from "../scenarios/types";
import { formatCheckBrief, formatCheckSummary, formatP95 } from "./check-format";

export type EvidenceFreshness = "current" | "stale";
export type ProgressStep = "Understand" | "Build" | "Test" | "Explain";
export type VerdictTone = "neutral" | "fail" | "met";

export interface OutcomeDescription {
  heading: string;
  body: string;
}

export interface RequirementVerdict {
  text: string;
  tone: VerdictTone;
  testId: string | null;
}

function stable(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(",")}}`;
}

/**
 * Session evidence key for the current engine.
 * Position and array order stay in the key so two drawings that differ only in
 * those fields remain distinct saved evidence.
 */
export function evidenceIdentity(architecture: Architecture, testId: string, seed: number, scenarioId = ""): string {
  const nodes = architecture.nodes.map((node) => ({
    id: node.id,
    type: node.type,
    label: node.label,
    position: node.position,
    config: node.config,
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
  const groups = architecture.groups.map((group) => ({ id: group.id, label: group.label, nodeIds: [...group.nodeIds] }));
  return stable({ engineVersion: ACTIVE_ENGINE_VERSION, scenarioId, testId, seed, nodes, edges, groups });
}

export function evidenceFreshness(storedKey: string | undefined, currentKey: string): EvidenceFreshness {
  if (!storedKey) return "stale";
  return storedKey === currentKey ? "current" : "stale";
}

export function worstFreshness(values: EvidenceFreshness[]): EvidenceFreshness {
  if (values.includes("stale")) return "stale";
  return "current";
}

function comparableResult(outcome: TestOutcome): string {
  return stable({
    testId: outcome.testId,
    name: outcome.name,
    visibility: outcome.visibility,
    passed: outcome.passed,
    checks: outcome.checks,
    engineVersion: outcomeEngineVersion(outcome) ?? null,
    diagnostics: outcome.diagnostics ?? [],
    simulation: outcome.simulation ? { ...outcome.simulation, architectureRevision: 0, id: "" } : null,
  });
}

const replayFreshness = new Map<string, EvidenceFreshness>();

export function freshnessFromSavedResult(
  saved: TestOutcome,
  scenario: Scenario,
  architecture: Architecture,
): EvidenceFreshness {
  if (!isCurrentEngineEvidence(saved)) return "stale";
  const test = [...scenario.publicTests, ...scenario.hiddenTests].find((item) => item.id === saved.testId);
  if (!test) return "stale";
  const seed = saved.simulation?.seed ?? saved.seed ?? 0;
  const cacheKey = stable({
    scenarioId: scenario.id,
    testId: saved.testId,
    seed,
    architecture: evidenceIdentity(architecture, saved.testId, seed, scenario.id),
    saved: comparableResult(saved),
  });
  const cached = replayFreshness.get(cacheKey);
  if (cached) return cached;
  const replay = evaluateScenarioTest(scenario, architecture, test, seed);
  const freshness = comparableResult(replay) === comparableResult(saved) ? "current" : "stale";
  replayFreshness.set(cacheKey, freshness);
  return freshness;
}

function testsFor(scenario: Scenario, outcome: TestOutcome): ScenarioTest[] {
  return outcome.visibility === "hidden" ? [...scenario.publicTests, ...scenario.hiddenTests] : scenario.publicTests;
}

function architectureCheck(scenario: Scenario, outcome: TestOutcome, check: CheckOutcome) {
  const test = testsFor(scenario, outcome).find((item) => item.id === outcome.testId);
  return test?.architectureChecks.find((item) => item.label === check.label) ?? null;
}

export const SIMULATION_UNAVAILABLE = "The graph could not be simulated.";
export const NOTHING_TO_TEST = "Nothing to test yet";
export const ADD_CLIENT_FOR_TRAFFIC = "Add a Client so there is traffic to test.";

export function nothingToSimulate(outcome: TestOutcome): boolean {
  return !outcome.simulation && (outcome.diagnostics ?? []).some((item) => item.code === "NO_INGRESS");
}

export function nothingToSimulateMessage(outcome: TestOutcome, architecture?: Architecture): string | null {
  if (!nothingToSimulate(outcome)) return null;
  if ((architecture?.nodes.length ?? 0) > 0) return ADD_CLIENT_FOR_TRAFFIC;
  return NOTHING_TO_TEST;
}

export function architectureForExplanation(
  current: Architecture,
  snapshot: Architecture | undefined,
  evidenceCurrent: boolean,
): Architecture | undefined {
  if (snapshot) return snapshot;
  if (evidenceCurrent) return current;
  return undefined;
}

export function visibleDiagnosticDetail(
  diagnostics: Array<{ message: string }> | undefined,
  hideDiagnosis: boolean,
): string {
  if (hideDiagnosis) return SIMULATION_UNAVAILABLE;
  return (diagnostics ?? []).map((item) => item.message).join(" ") || SIMULATION_UNAVAILABLE;
}

export function publicSimulationDiagnostic(
  simulation: unknown,
  diagnostics: Array<{ message: string }> | undefined,
  hideDiagnosis: boolean,
): string | null {
  if (simulation) return null;
  return visibleDiagnosticDetail(diagnostics, hideDiagnosis);
}

function arrivalRate(outcome: TestOutcome, scenario: Scenario): number {
  return scenario.publicTests.find((test) => test.id === outcome.testId)?.workload.arrivalRps
    ?? scenario.hiddenTests.find((test) => test.id === outcome.testId)?.workload.arrivalRps
    ?? scenario.baseWorkload.arrivalRps;
}

function configuredCapacity(architecture: Architecture | undefined, label: string): number | null {
  const node = architecture?.nodes.find((item) => item.label === label);
  if (!node) return null;
  const replicas = node.config.replicas;
  const perReplica = node.config.capacityPerReplica;
  if (!Number.isFinite(replicas) || !Number.isFinite(perReplica)) return null;
  return replicas * perReplica;
}

const PLAIN_FAILURES: Record<string, string> = {
  duplicateSideEffects: "The campaign was published twice.",
  unauthorizedExecutions: "The unauthorized publish ran.",
  workflowRecovered: "The unfinished publish was not recovered.",
  blindRetries: "The crash was retried before the outcome was known.",
  safeResolutions: "The outcome was not reconciled from evidence.",
  alteredExecutions: "The publish ran after its approved details changed.",
  reauthorizationEnforced: "Reauthorization was not required.",
  unknownOutcomesPreserved: "The unknown outcome was not kept unresolved.",
};

function metricName(actual: string): string | null {
  const match = actual.match(/^([A-Za-z0-9]+) /);
  return match?.[1] ?? null;
}

function plainFailedCheck(check: CheckOutcome): string {
  const metric = metricName(check.actual);
  if (metric && PLAIN_FAILURES[metric]) return PLAIN_FAILURES[metric]!;
  const summary = formatCheckSummary(check);
  return summary.endsWith(".") ? summary : `${summary}.`;
}

export function componentMayBeNamed(
  outcome: TestOutcome,
  scenario: Scenario,
  architecture: Architecture | undefined,
  label: string | null,
): boolean {
  if (!label) return false;
  const sample = outcome.simulation?.nodes.find((node) => node.label === label);
  if (!sample) return false;
  const capacity = configuredCapacity(architecture, label);
  const arrival = arrivalRate(outcome, scenario);
  const belowArrivals = capacity !== null && arrival > capacity;
  const waiting = sample.queueDepth > 0;
  return sample.health === "saturated" || sample.health === "unavailable" || (waiting && belowArrivals);
}

export function visibleCheckNote(
  outcome: TestOutcome,
  check: CheckOutcome,
  scenario: Scenario,
  architecture: Architecture | undefined,
  hideDiagnosis: boolean,
): string | null {
  if (hideDiagnosis || check.passed || !check.consequence) return null;
  if (check.originLabel && !componentMayBeNamed(outcome, scenario, architecture, check.originLabel)) return null;
  return check.consequence;
}

export function plainCampaignFailure(check: CheckOutcome): string | null {
  const metric = metricName(check.actual);
  return metric && PLAIN_FAILURES[metric] ? PLAIN_FAILURES[metric]! : null;
}

const BUDGET_NOTE = "Token budget was exhausted";
const BUDGET_TYPES = new Set(["agent-harness", "agent-orchestrator", "specialized-agent", "token-budget"]);

function workflowFailed(check: CheckOutcome): boolean {
  return !check.passed && plainCampaignFailure(check) !== null;
}

function testedWorkload(scenario: Scenario, outcome: TestOutcome) {
  const test = testsFor(scenario, outcome).find((item) => item.id === outcome.testId);
  return { ...scenario.baseWorkload, ...(test?.workload ?? {}) };
}

function componentsOverCapacityOrDown(outcome: TestOutcome): boolean {
  return (outcome.simulation?.nodes ?? []).some((node) => node.health === "saturated" || node.health === "unavailable");
}

export function tokenBudgetExplanation(
  outcome: TestOutcome,
  scenario: Scenario,
  architecture: Architecture | undefined,
  hideDiagnosis: boolean,
): string | null {
  const simulation = outcome.simulation;
  if (hideDiagnosis || outcome.passed || !simulation) return null;
  if (!simulation.notes.some((note) => note.includes(BUDGET_NOTE))) return null;
  if (outcome.checks.some(workflowFailed)) return null;

  const finished = Math.round(simulation.throughput * simulation.durationSec);
  const workload = testedWorkload(scenario, outcome);
  const runsPerSec = workload.agentRunsPerSec > 0 ? workload.agentRunsPerSec : workload.arrivalRps;
  const total = Math.round(runsPerSec * workload.durationSec);
  const budgeted = (architecture?.nodes ?? []).filter((node) => BUDGET_TYPES.has(node.type) && node.config.tokenBudget > 0);
  const lead = budgeted.length === 1
    ? `The ${budgeted[0]!.label} ran out of tokens`
    : "The token budget ran out";
  const sentences = [`${lead}, so only about ${finished} of ${total} runs finished.`];
  if (!componentsOverCapacityOrDown(outcome)) sentences.push("The components weren't overloaded.");
  return sentences.join(" ");
}

function failureCause(outcome: TestOutcome, scenario: Scenario, architecture: Architecture | undefined): string {
  const failed = outcome.checks.filter((check) => !check.passed);
  const originLabel = failed.find((check) => check.originLabel)?.originLabel ?? null;
  const sample = originLabel ? outcome.simulation?.nodes.find((node) => node.label === originLabel) : undefined;
  const capacity = originLabel ? configuredCapacity(architecture, originLabel) : null;
  const arrival = arrivalRate(outcome, scenario);
  const belowArrivals = capacity !== null && arrival > capacity;
  const waiting = Boolean(sample && sample.queueDepth > 0);
  const overCapacity = sample?.health === "saturated";
  const down = sample?.health === "unavailable";
  const nameOrigin = componentMayBeNamed(outcome, scenario, architecture, originLabel);
  const sentences: string[] = [];
  if (nameOrigin && originLabel && belowArrivals && capacity !== null) {
    sentences.push(`${originLabel} can't keep up. It handles ${capacity}/s and ${arrival}/s arrive.`);
  } else if (nameOrigin && originLabel && overCapacity) {
    sentences.push(`${originLabel} is over capacity.`);
  } else if (nameOrigin && originLabel && down) {
    sentences.push(`${originLabel} is down.`);
  }
  if (nameOrigin && waiting && originLabel) sentences.push(`Work is waiting at ${originLabel}.`);
  const observed = outcome.simulation?.nodes.filter((node) => node.health === "saturated" || node.health === "unavailable") ?? [];
  for (const node of observed) {
    if (node.label === originLabel) continue;
    sentences.push(`${node.label} is ${node.health === "saturated" ? "over capacity" : "down"}.`);
  }
  if (sentences.length === 0) return failed.map(plainFailedCheck).join(" ");
  const limit = failed[0] ? formatCheckSummary(failed[0]) : "A public check failed.";
  sentences.push(limit.endsWith(".") ? limit : `${limit}.`);
  return sentences.join(" ");
}

export function describeOutcome(outcome: TestOutcome, scenario: Scenario, hideDiagnosis = false, architecture?: Architecture): OutcomeDescription {
  const heading = outcome.passed ? `${outcome.name} holds` : `${outcome.name} fails`;
  const emptyMessage = nothingToSimulateMessage(outcome, architecture);
  if (emptyMessage) {
    return { heading: emptyMessage, body: emptyMessage };
  }
  if (!outcome.simulation) {
    return { heading, body: visibleDiagnosticDetail(outcome.diagnostics, hideDiagnosis) };
  }
  if (hideDiagnosis) {
    const failed = outcome.checks.filter((check) => !check.passed);
    if (failed.length === 0) {
      return { heading, body: `Observed throughput ${outcome.simulation.throughput}/s, p95 ${formatP95(outcome.simulation.p95Ms)}.` };
    }
    return {
      heading,
      body: failed.map((check) => formatCheckSummary(check)).join(". "),
    };
  }
  if (outcome.passed) {
    const arrival = arrivalRate(outcome, scenario);
    return {
      heading,
      body: `Observed throughput ${outcome.simulation.throughput}/s, p95 ${formatP95(outcome.simulation.p95Ms)}, against an arrival rate of ${arrival}/s.`,
    };
  }

  const budget = tokenBudgetExplanation(outcome, scenario, architecture, hideDiagnosis);
  const failedArchitecture = outcome.checks.find((check) => !check.passed && architectureCheck(scenario, outcome, check));
  if (failedArchitecture) {
    const recovery = outcome.simulation.recoverySec === Number.POSITIVE_INFINITY ? " Recovery never completed." : "";
    const brief = `${formatCheckBrief(failedArchitecture)}${recovery}`;
    return {
      heading,
      body: budget ? `${budget} ${brief}` : brief,
    };
  }

  const cause = failureCause(outcome, scenario, architecture);
  return { heading, body: budget ? `${budget} ${cause}` : cause };
}

function coveringTests(requirementId: string, publicTests: ScenarioTest[]): ScenarioTest[] {
  return publicTests.filter((test) => (
    test.checks.some((check) => check.requirementId === requirementId)
    || test.architectureChecks.some((check) => check.requirementId === requirementId)
  ));
}

export function requirementVerdict(input: {
  requirementId: string;
  publicTests: ScenarioTest[];
  results: TestOutcome[];
  freshnessByTest: Record<string, EvidenceFreshness>;
}): RequirementVerdict {
  const covering = coveringTests(input.requirementId, input.publicTests);
  if (covering.length === 0) {
    return { text: "No public test covers this", tone: "neutral", testId: null };
  }

  const publicIds = new Set(input.publicTests.map((test) => test.id));
  const relevant = input.results.filter((result) => publicIds.has(result.testId) && result.visibility === "public" && !nothingToSimulate(result));
  const ran = covering.filter((test) => relevant.some((result) => result.testId === test.id));
  const failing = relevant.flatMap((result) => {
    if (nothingToSimulate(result)) return [];
    return result.checks
      .filter((check) => check.requirementId === input.requirementId && !check.passed)
      .map((check) => ({ check, result }));
  });

  let text: string;
  let tone: VerdictTone;
  let testId: string | null = covering[0]?.id ?? null;
  if (failing[0]) {
    const brief = plainCampaignFailure(failing[0].check) ?? formatCheckBrief(failing[0].check);
    const named = `Not met in ${failing[0].result.name}.`;
    text = brief.endsWith(".") ? `${named} ${brief}` : `${named} ${brief}`;
    tone = "fail";
    testId = failing[0].result.testId;
  } else if (ran.length < covering.length) {
    text = "Not tested yet";
    tone = "neutral";
    testId = covering.find((test) => !ran.some((item) => item.id === test.id))?.id ?? testId;
  } else {
    const names = [...new Set(ran.map((test) => test.name))];
    const current = ran.every((test) => (input.freshnessByTest[test.id] ?? "stale") === "current");
    text = `Met in ${names.join(", ")}`;
    tone = current ? "met" : "neutral";
    testId = ran[0]?.id ?? testId;
  }

  const notes = ran.flatMap((test) => {
    const result = relevant.find((item) => item.testId === test.id);
    const freshness = input.freshnessByTest[test.id] ?? "stale";
    if (!result || freshness === "current") return [];
    return result.simulation ? [`at rev ${result.simulation.architectureRevision}`] : [];
  });
  if (notes.length > 0 && ran.length > 0 && text !== "Not tested yet") text = `${text} ${notes[0]}`;
  return { text, tone, testId };
}

export function progressStep(input: {
  nodeCount: number;
  publicTests: ScenarioTest[];
  results: TestOutcome[];
  freshness: EvidenceFreshness;
}): ProgressStep {
  if (input.nodeCount === 0) return "Understand";
  if (input.results.some((result) => result.visibility === "public") && input.freshness !== "current") return "Test";
  const publicResults = input.results.filter((result) => result.visibility === "public");
  const everyPassed = input.publicTests.length > 0 && input.publicTests.every((test) => (
    publicResults.some((result) => result.testId === test.id && result.passed)
  ));
  if (everyPassed && input.freshness === "current") return "Explain";
  return "Build";
}

export function mergePublicRun(previousResults: TestOutcome[], freshPublic: TestOutcome[]): {
  previousResults: TestOutcome[];
  results: TestOutcome[];
  activeResultId: string | null;
} {
  const replaced = new Set(freshPublic.map((result) => result.testId));
  const kept = previousResults.filter((result) => !replaced.has(result.testId));
  const failing = freshPublic.find((result) => !result.passed);
  return {
    previousResults,
    results: [...kept, ...freshPublic],
    activeResultId: failing?.testId ?? freshPublic.at(-1)?.testId ?? null,
  };
}

export function displayMetric(value: number): string {
  return value === Number.POSITIVE_INFINITY ? "Never" : String(value);
}

export function freshnessFor(
  testId: string | undefined,
  keys: Record<string, string>,
  architecture: Architecture,
  seed: number,
  scenarioId = "",
  saved?: TestOutcome,
  scenario?: Scenario | null,
): EvidenceFreshness {
  if (!testId) return "current";
  if (saved && !isCurrentEngineEvidence(saved)) return "stale";
  if (keys[testId]) return evidenceFreshness(keys[testId], evidenceIdentity(architecture, testId, seed, scenarioId));
  if (saved && scenario) return freshnessFromSavedResult(saved, scenario, architecture);
  return saved ? "stale" : "current";
}

export function publicTestsReady(input: {
  publicTests: ScenarioTest[];
  results: TestOutcome[];
  freshnessByTest: Record<string, EvidenceFreshness>;
}): boolean {
  if (input.publicTests.length === 0) return false;
  return input.publicTests.every((test) => {
    const result = input.results.find((item) => item.testId === test.id && item.visibility === "public");
    return Boolean(result?.passed) && input.freshnessByTest[test.id] === "current";
  });
}

export function selectedOutcome(
  results: TestOutcome[],
  activeResultId: string | null,
  permittedIds?: readonly string[],
): TestOutcome | undefined {
  const pool = permittedIds ? results.filter((result) => permittedIds.includes(result.testId)) : results;
  if (!activeResultId) return pool.at(-1);
  if (permittedIds && !permittedIds.includes(activeResultId)) return undefined;
  return pool.find((result) => result.testId === activeResultId);
}

export function permittedEvidenceIds(scenario: Scenario | null | undefined, reportPresent: boolean): string[] | undefined {
  if (!scenario) return undefined;
  return [
    ...scenario.publicTests.map((test) => test.id),
    ...(reportPresent ? scenario.hiddenTests.map((test) => test.id) : []),
  ];
}

export function restoreActiveResultId(input: {
  savedId: string | null | undefined;
  results: Array<{ testId: string; visibility: "public" | "hidden" }>;
  publicTestIds: string[];
  hiddenTestIds: string[];
  reportPresent: boolean;
}): string | null {
  const scenarioKnown = input.publicTestIds.length > 0 || input.hiddenTestIds.length > 0;
  const permitted = new Set([
    ...input.publicTestIds,
    ...(input.reportPresent ? input.hiddenTestIds : []),
  ]);
  if (input.savedId && permitted.has(input.savedId)) return input.savedId;
  if (
    !scenarioKnown
    && input.savedId
    && input.results.some((result) => (
      result.testId === input.savedId && (result.visibility === "public" || input.reportPresent)
    ))
  ) {
    return input.savedId;
  }
  const publicResults = input.results.filter((result) => (
    result.visibility === "public" && (!scenarioKnown || input.publicTestIds.includes(result.testId))
  ));
  if (publicResults.length > 0) return publicResults.at(-1)?.testId ?? null;
  if (!input.reportPresent) return null;
  const hiddenResults = input.results.filter((result) => (
    result.visibility === "hidden" && (!scenarioKnown || input.hiddenTestIds.includes(result.testId))
  ));
  return hiddenResults.at(-1)?.testId ?? null;
}

export function chartUsesSeconds(values: number[]): boolean {
  return values.some((value) => Number.isFinite(value) && value >= 1000);
}

export function chartDisplayValue(ms: number, seconds: boolean): number {
  if (!Number.isFinite(ms)) return ms;
  return seconds ? ms / 1000 : ms;
}

export function chartSeries(
  timeline: Array<{ t: number; p95Ms: number }>,
  previous: Array<{ t: number; p95Ms: number }> = [],
): Array<{ t: number; p95Ms: number; previous?: number }> {
  return timeline.map((point) => ({
    t: point.t,
    p95Ms: point.p95Ms,
    previous: previous.find((item) => item.t === point.t)?.p95Ms,
  }));
}
