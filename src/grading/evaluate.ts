import { hasType } from "../domain/architecture";
import type { Architecture, ComponentType } from "../domain/types";
import { runGraphSimulation } from "../simulation/graph/engine";
import type { SimulationDiagnostic } from "../simulation/graph/types";
import type { SimulationResult } from "../simulation/types";
import type { ArchitectureCheck, MetricCheck, Scenario, ScenarioTest } from "../scenarios/types";
import { ACTIVE_ENGINE_VERSION } from "./active-engine";

export interface CheckOutcome {
  label: string;
  passed: boolean;
  expected: string;
  actual: string;
  requirementId: string;
  originLabel: string | null;
  consequence: string;
}

export interface TestOutcome {
  testId: string;
  name: string;
  visibility: "public" | "hidden";
  passed: boolean;
  seed?: number;
  engineVersion?: string;
  diagnostics?: SimulationDiagnostic[];
  simulation: SimulationResult | null;
  checks: CheckOutcome[];
}

export function outcomeEngineVersion(outcome: TestOutcome): string | undefined {
  return outcome.engineVersion ?? outcome.simulation?.engineVersion;
}

export function isCurrentEngineEvidence(outcome: TestOutcome): boolean {
  if (outcome.engineVersion !== ACTIVE_ENGINE_VERSION) return false;
  if (!outcome.simulation) return true;
  return outcome.simulation.engineVersion === ACTIVE_ENGINE_VERSION;
}

function metricValue(simulation: SimulationResult, metric: MetricCheck["metric"]): number {
  return simulation[metric];
}

function evaluateMetric(simulation: SimulationResult, check: MetricCheck): CheckOutcome {
  const actual = metricValue(simulation, check.metric);
  const passed = check.op === "gte" ? actual >= check.value : actual <= check.value;
  return {
    label: check.label,
    passed,
    expected: `${check.metric} ${check.op === "gte" ? ">=" : "<="} ${check.value}`,
    actual: `${check.metric} = ${actual}`,
    requirementId: check.requirementId,
    originLabel: simulation.bottleneckLabel,
    consequence: passed
      ? "The measured simulation output stayed inside the threshold."
      : `The failure shows up at ${simulation.bottleneckLabel ?? "the request path"}, with downstream latency, errors, or dropped work.`,
  };
}

function unavailableMetric(check: MetricCheck, diagnostics: SimulationDiagnostic[]): CheckOutcome {
  const detail = diagnostics.map((item) => item.message).join(" ") || "The graph could not be simulated.";
  return {
    label: check.label,
    passed: false,
    expected: `${check.metric} ${check.op === "gte" ? ">=" : "<="} ${check.value}`,
    actual: "simulation unavailable",
    requirementId: check.requirementId,
    originLabel: null,
    consequence: detail,
  };
}

function evaluateArchitecture(architecture: Architecture, check: ArchitectureCheck): CheckOutcome {
  const present = (type: string) => hasType(architecture, type as ComponentType);
  const anyOk = check.anyOfTypes ? check.anyOfTypes.some(present) : true;
  const allOk = check.allOfTypes ? check.allOfTypes.every(present) : true;
  const passed = anyOk && allOk;
  return {
    label: check.label,
    passed,
    expected: check.anyOfTypes ? `one of: ${check.anyOfTypes.join(", ")}` : `all of: ${(check.allOfTypes ?? []).join(", ")}`,
    actual: passed ? "constraint satisfied" : "constraint missing",
    requirementId: check.requirementId,
    originLabel: null,
    consequence: passed ? "The architecture includes a control this requirement depends on." : "The simulation may still run, but this requirement is not structurally supported.",
  };
}

export function evaluateScenarioTest(scenario: Scenario, architecture: Architecture, test: ScenarioTest, seed: number): TestOutcome {
  const outcome = runGraphSimulation({
    architecture,
    workload: { ...scenario.baseWorkload, ...test.workload },
    fault: test.fault,
    seed,
    track: scenario.track,
  });
  const simulation = outcome.result;
  const diagnostics = outcome.diagnostics;
  const checks = [
    ...test.checks.map((check) => (simulation ? evaluateMetric(simulation, check) : unavailableMetric(check, diagnostics))),
    ...test.architectureChecks.map((check) => evaluateArchitecture(architecture, check)),
  ];
  return {
    testId: test.id,
    name: test.name,
    visibility: test.visibility,
    passed: Boolean(simulation) && diagnostics.length === 0 && checks.every((check) => check.passed),
    seed,
    engineVersion: ACTIVE_ENGINE_VERSION,
    diagnostics,
    simulation,
    checks,
  };
}
