import type { InterviewMode } from "../domain/types";
import type { Scenario } from "../scenarios/types";
import type { Architecture } from "../domain/types";
import type { TestOutcome } from "../grading/evaluate";
import { INTERVIEW_SAFE_REPLY } from "./interview-guard";
import { publicSimulationDiagnostic } from "../ui/workspace-evidence";

export type CompanionCapability =
  | "clarify-requirements"
  | "ask-interview-question"
  | "challenge-assumption"
  | "mutate-when-directed"
  | "run-requested-simulation"
  | "report-simulation-evidence"
  | "critique-placement"
  | "explain-constraint"
  | "discuss-patterns"
  | "discuss-tradeoffs"
  | "recommend-component";

export interface CompanionContext {
  mode: InterviewMode;
  reviewUnlocked: boolean;
  capabilities: CompanionCapability[];
  scenario: {
    title: string;
    summary: string;
    requirements: string[];
    objectives: string[];
    budget: string;
    teachingNotes?: Array<{ concept: string; constraint: string; pattern: string; contrast: string }>;
    referenceOutline?: string[];
  } | null;
  architecture: {
    revision: number;
    nodes: Array<{ id: string; type: string; label: string; config: Architecture["nodes"][number]["config"] }>;
    edges: Array<{ source: string; target: string; kind: string }>;
  };
  recentDecisions: string[];
  simulation: Array<{
    testId: string;
    name: string;
    passed: boolean;
    throughput: number | null;
    p95Ms: number | null;
    errorRate: number | null;
    diagnostic: string | null;
  }>;
}

const INTERVIEW_CAPABILITIES: CompanionCapability[] = [
  "clarify-requirements",
  "ask-interview-question",
  "challenge-assumption",
  "mutate-when-directed",
  "run-requested-simulation",
  "report-simulation-evidence",
];

const TUTOR_CAPABILITIES: CompanionCapability[] = [
  ...INTERVIEW_CAPABILITIES,
  "critique-placement",
  "explain-constraint",
  "discuss-patterns",
  "discuss-tradeoffs",
  "recommend-component",
];

export function effectiveCompanionMode(mode: InterviewMode, reviewUnlocked: boolean): InterviewMode {
  if (reviewUnlocked) return "tutor";
  if (mode === "interview") return "interview";
  if (mode === "tutor" || mode === "guided") return "tutor";
  return mode === "sandbox" || mode === "drill" ? "tutor" : mode;
}

export function capabilitiesFor(mode: InterviewMode, reviewUnlocked: boolean): CompanionCapability[] {
  return effectiveCompanionMode(mode, reviewUnlocked) === "interview" ? INTERVIEW_CAPABILITIES : TUTOR_CAPABILITIES;
}

export function isExplicitMutation(message: string): boolean {
  return /^(add|connect|remove|delete|set|increase|clone)\b/i.test(message.trim()) || /\b(replicas|worker count)\b/i.test(message);
}

export function isSimulationRequest(message: string): boolean {
  return /\b(run|simulate|simulation)\b/i.test(message);
}

export function requestsSimulationEvidence(message: string): boolean {
  return /\b(p95|throughput|error rate|failed check|simulation result|what did the (test|simulation)|evidence from)\b/i.test(message);
}

export function requestsAssistance(message: string): boolean {
  const text = message.toLowerCase();
  if (isExplicitMutation(message) || isSimulationRequest(message) || requestsSimulationEvidence(message)) return false;
  return [
    /does this (?:design )?make sense/,
    /make sense here/,
    /is this (ok|okay|correct|right|good|fine|reasonable)/,
    /should i\b/,
    /what should/,
    /what would you/,
    /where (should|does|do) /,
    /recommend/,
    /suggest/,
    /\bhint\b/,
    /how (do|can|should) i\b/,
    /what am i missing/,
    /is my (design|architecture|placement)/,
    /best (way|architecture|design|place)/,
    /can you (check|review|critique|look)/,
    /what('s| is) wrong/,
    /why did .+ fail/,
    /how (do|can) i fix/,
    /does .+ belong/,
    /right place/,
    /how would (a |an )?(staff|senior|you)/,
    /\bthoughts\??$/,
    /what do you think/,
    /am i (on the right|missing)/,
    /is (this|that) the right/,
  ].some((pattern) => pattern.test(text));
}

/** Interview mode treats any non-command question as interviewer work, including indirect asks. */
export function interviewMustNotAdvise(message: string): boolean {
  if (isExplicitMutation(message) || isSimulationRequest(message) || requestsSimulationEvidence(message)) return false;
  if (/requirements|objective|what does the prompt require|^inspect\b|show architecture|list .*components|supported components/i.test(message.trim())) {
    return false;
  }
  return requestsAssistance(message) || /[?]/.test(message) || /^(how|why|what|should|is|does|can|could|would)\b/i.test(message.trim());
}

export function matchPublicTest(scenario: Scenario | null, message: string) {
  if (!scenario) return null;
  const lower = message.toLowerCase();
  return scenario.publicTests.find((test) => lower.includes(test.name.toLowerCase()) || lower.includes(test.id)) ?? null;
}

export function explicitHelpRequest(message: string): boolean {
  return /\b(explain|recommend|tell me|give me|i(?:'m| am) stuck|what should i add|show me)\b/i.test(message);
}

export function buildCompanionContext(input: {
  mode: InterviewMode;
  reviewUnlocked: boolean;
  scenario: Scenario | null;
  architecture: Architecture;
  recentDecisions: string[];
  results: TestOutcome[];
}): CompanionContext {
  const mode = effectiveCompanionMode(input.mode, input.reviewUnlocked);
  const interview = mode === "interview";
  return {
    mode,
    reviewUnlocked: input.reviewUnlocked,
    capabilities: capabilitiesFor(input.mode, input.reviewUnlocked),
    scenario: input.scenario
      ? {
          title: input.scenario.title,
          summary: input.scenario.summary,
          requirements: input.scenario.requirements.map((item) => item.text),
          objectives: input.scenario.customerObjectives,
          budget: input.scenario.budget,
          ...(interview
            ? {}
            : {
                teachingNotes: input.scenario.teachingNotes.map((note) => ({
                  concept: note.concept,
                  constraint: note.constraint,
                  pattern: note.pattern,
                  contrast: note.contrast,
                })),
                referenceOutline: input.reviewUnlocked ? input.scenario.referenceOutline : undefined,
              }),
        }
      : null,
    architecture: {
      revision: input.architecture.revision,
      nodes: input.architecture.nodes.map((node) => ({
        id: node.id,
        type: node.type,
        label: node.label,
        config: node.config,
      })),
      edges: input.architecture.edges.map((edge) => ({ source: edge.source, target: edge.target, kind: edge.kind })),
    },
    recentDecisions: input.recentDecisions.slice(-8),
    simulation: input.results
      .filter((result) => result.visibility !== "hidden" || input.reviewUnlocked)
      .map((result) => ({
        testId: result.testId,
        name: result.name,
        passed: result.passed,
        throughput: result.simulation?.throughput ?? null,
        p95Ms: result.simulation?.p95Ms ?? null,
        errorRate: result.simulation?.errorRate ?? null,
        diagnostic: publicSimulationDiagnostic(result.simulation, result.diagnostics, interview),
      })),
  };
}

export function interviewAssistanceReply(scenario: Scenario | null): string {
  const requirement = scenario?.requirements[0]?.text ?? "the stated requirements";
  return `${INTERVIEW_SAFE_REPLY} Requirement to account for: ${requirement}`;
}

export function simulationEvidenceReply(result: {
  name: string;
  passed: boolean;
  throughput: number | null;
  p95Ms: number | null;
  errorRate: number | null;
  failedChecks: string[];
  diagnostic?: string | null;
} | null): string {
  if (!result) return "No public simulation result is available yet. Run a named public test and I will report the engine measurements.";
  const checks = result.failedChecks.length > 0 ? ` Failed checks: ${result.failedChecks.join("; ")}.` : "";
  if (result.diagnostic || result.throughput == null || result.p95Ms == null || result.errorRate == null) {
    return `${result.name} failed. ${result.diagnostic ?? "The graph could not be simulated."}${checks}`;
  }
  return `${result.name} ${result.passed ? "passed" : "failed"}. Throughput ${result.throughput}/s, p95 ${result.p95Ms} ms, error rate ${(result.errorRate * 100).toFixed(1)}%.${checks} These numbers come from the simulator.`;
}
