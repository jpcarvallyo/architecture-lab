import type { Architecture, Difficulty, Track } from "../domain/types";
import type { FaultKind, Workload } from "../simulation/types";

export interface ScenarioRequirement {
  id: string;
  text: string;
  kind: "functional" | "nonfunctional" | "constraint";
}

export interface MetricCheck {
  metric:
    | "throughput"
    | "p95Ms"
    | "errorRate"
    | "availability"
    | "duplicateSideEffects"
    | "unauthorizedExecutions"
    | "contextOverflows"
    | "droppedFrames"
    | "mainThreadUtilization"
    | "dataLoss"
    | "queueDepthPeak"
    | "recoverySec"
    | "lightTenantCompletion"
    | "workflowRecovered"
    | "blindRetries"
    | "alteredExecutions"
    | "reauthorizationEnforced"
    | "unknownOutcomesPreserved"
    | "safeResolutions";
  op: "gte" | "lte";
  value: number;
  requirementId: string;
  label: string;
}

export interface ArchitectureCheck {
  id: string;
  label: string;
  requirementId: string;
  /** Component types that must be present. Multiple designs can still pass if they meet the metric checks. */
  anyOfTypes?: string[];
  allOfTypes?: string[];
}

export interface ScenarioTest {
  id: string;
  name: string;
  visibility: "public" | "hidden";
  description: string;
  workload: Partial<Workload>;
  fault: { kind: FaultKind; atSec: number };
  checks: MetricCheck[];
  architectureChecks: ArchitectureCheck[];
}

export interface TeachingNote {
  concept: string;
  constraint: string;
  failure: string;
  pattern: string;
  newProblems: string;
  inappropriateWhen: string;
  contrast: string;
  practice: string;
}

export interface Scenario {
  schemaVersion: 1;
  id: string;
  title: string;
  track: Track;
  difficulty: Difficulty;
  durationMin: number;
  patterns: string[];
  summary: string;
  customerObjectives: string[];
  requirements: ScenarioRequirement[];
  trafficAssumptions: string[];
  budget: string;
  availableComponents: string[];
  starterArchitecture: Architecture | null;
  publicTests: ScenarioTest[];
  hiddenTests: ScenarioTest[];
  hints: string[];
  teachingNotes: TeachingNote[];
  referenceOutline: string[];
  baseWorkload: Workload;
}
