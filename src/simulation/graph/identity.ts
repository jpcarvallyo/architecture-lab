import type { Architecture } from "../../domain/types";
import type { ArchitectureCheck, MetricCheck, Scenario, ScenarioTest } from "../../scenarios/types";
import type { FaultInjection, Workload } from "../types";
import { ENGINE_VERSION, ROUTING_SCHEMA_VERSION } from "./types";

export const LEGACY_ENGINE_VERSION = "coordinate-timestep-v1";

function sortedRecord(value: Record<string, unknown>): Record<string, unknown> {
  const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries);
}

function canonicalMetric(check: MetricCheck): [string, string, number, string] {
  return [check.metric, check.op, check.value, check.requirementId];
}

function compareMetric(a: MetricCheck, b: MetricCheck): number {
  return (
    a.metric.localeCompare(b.metric) ||
    a.op.localeCompare(b.op) ||
    a.value - b.value ||
    a.requirementId.localeCompare(b.requirementId)
  );
}

function canonicalTypeList(list: string[] | undefined): { missing: true } | { missing: false; types: string[] } {
  if (list === undefined) return { missing: true };
  return { missing: false, types: [...list].sort((a, b) => a.localeCompare(b)) };
}

function canonicalArchitectureCheck(check: ArchitectureCheck) {
  return {
    id: check.id,
    requirementId: check.requirementId,
    anyOfTypes: canonicalTypeList(check.anyOfTypes),
    allOfTypes: canonicalTypeList(check.allOfTypes),
  };
}

export interface IdentityInput {
  architecture: Architecture;
  scenario: Pick<Scenario, "id" | "track">;
  test: Pick<ScenarioTest, "id" | "visibility" | "checks" | "architectureChecks" | "workload" | "fault">;
  workload: Workload;
  fault: FaultInjection;
  seed: number;
}

export function graphSimulationIdentity(input: IdentityInput): string {
  const nodes = [...input.architecture.nodes]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((node) => ({
      id: node.id,
      type: node.type,
      config: sortedRecord(node.config as unknown as Record<string, unknown>),
      trustZone: node.trustZone,
      tenantScope: node.tenantScope,
      dataOwner: node.dataOwner,
    }));
  const edges = [...input.architecture.edges]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      kind: edge.kind,
      boundary: edge.boundary,
    }));
  const metricChecks = [...input.test.checks].sort(compareMetric).map(canonicalMetric);
  const architectureChecks = [...input.test.architectureChecks]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(canonicalArchitectureCheck);
  return JSON.stringify({
    engineVersion: ENGINE_VERSION,
    routingSchemaVersion: ROUTING_SCHEMA_VERSION,
    scenarioId: input.scenario.id,
    track: input.scenario.track,
    testId: input.test.id,
    visibility: input.test.visibility,
    workload: sortedRecord(input.workload as unknown as Record<string, unknown>),
    fault: sortedRecord(input.fault as unknown as Record<string, unknown>),
    metricChecks,
    architectureChecks,
    seed: input.seed,
    nodes,
    edges,
  });
}

export function resultCanGradeEngine(resultEngineVersion: string, activeEngineVersion: string): boolean {
  return resultEngineVersion === activeEngineVersion && activeEngineVersion === ENGINE_VERSION;
}
