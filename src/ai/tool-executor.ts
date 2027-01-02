import { activityFromCommit, type ActivityEntry } from "../domain/activity";
import { applyCommand } from "../domain/commands";
import { CATALOG } from "../domain/catalog";
import type { Architecture, ArchitectureCommand, InterviewMode } from "../domain/types";
import { evaluateScenarioTest, type TestOutcome } from "../grading/evaluate";
import { resultIsStale } from "../grading/grade-results";
import { evidenceIdentity } from "../ui/workspace-evidence";
import type { ScenarioTest } from "../scenarios/types";
import type { Scenario } from "../scenarios/types";
import {
  operationsMatch,
  operationFromCall,
  type CandidateAuthorization,
} from "./authorization";
import {
  isMutationTool,
  isReadTool,
  parseArchitectureTool,
  type ArchitectureToolCall,
  type MutationToolCall,
} from "./tools";

export type ToolCaller = "offline" | "model" | "candidate";

export interface RequestBinding {
  attemptId: string | null;
  mode: InterviewMode;
  interviewLocked: boolean;
  reviewUnlocked: boolean;
  stateGeneration: number;
  requestId: string;
  cancelled: boolean;
  requestEpoch?: number;
}

export interface ToolSession {
  attemptId: string | null;
  mode: InterviewMode;
  interviewLocked: boolean;
  reviewUnlocked: boolean;
  stateGeneration: number;
  requestEpoch: number;
  activeRequestId: string | null;
  cancelledRequestIds: string[];
  architecture: Architecture;
  past: Architecture[];
  future: Architecture[];
  scenario: Scenario | null;
  seed: number;
  results: TestOutcome[];
  evidenceKeys: Record<string, string>;
  activity: ActivityEntry[];
  userMutations: number;
  assistantMutations: number;
  consumedAuthorizationIds: string[];
  pendingProposal: CandidateAuthorization | null;
}

export interface ToolBatchInput {
  caller: ToolCaller;
  binding: RequestBinding;
  authorization: CandidateAuthorization | null;
  calls: Array<ArchitectureToolCall | { name: string; args: Record<string, unknown> }>;
  activeRequestId: string;
  proposal?: CandidateAuthorization;
}

export type ToolBatchResult =
  | { ok: true; session: ToolSession; result: unknown }
  | { ok: false; code: string; error: string; session: ToolSession };

export function createToolSession(input: {
  attemptId: string | null;
  mode: InterviewMode;
  interviewLocked: boolean;
  reviewUnlocked: boolean;
  architecture: Architecture;
  scenario: Scenario | null;
  seed: number;
  stateGeneration?: number;
}): ToolSession {
  return {
    attemptId: input.attemptId,
    mode: input.mode,
    interviewLocked: input.interviewLocked,
    reviewUnlocked: input.reviewUnlocked,
    stateGeneration: input.stateGeneration ?? 0,
    requestEpoch: 0,
    activeRequestId: null,
    cancelledRequestIds: [],
    architecture: input.architecture,
    past: [],
    future: [],
    scenario: input.scenario,
    seed: input.seed,
    results: [],
    evidenceKeys: {},
    activity: [],
    userMutations: 0,
    assistantMutations: 0,
    consumedAuthorizationIds: [],
    pendingProposal: null,
  };
}

function annotate(
  activity: ActivityEntry[],
  before: Architecture,
  after: Architecture,
  source: "candidate" | "assistant",
  kind: "mutation" | "undo" | "redo",
): ActivityEntry[] {
  const entry = activityFromCommit({ before, after, source, kind });
  return entry ? [...activity, entry] : activity;
}

export function commitGraphChange(
  session: ToolSession,
  architecture: Architecture,
  source: "candidate" | "assistant",
): ToolSession {
  if (architecture === session.architecture) return session;
  return {
    ...session,
    past: [...session.past, session.architecture],
    future: [],
    architecture,
    stateGeneration: session.stateGeneration + 1,
    activity: annotate(session.activity, session.architecture, architecture, source, "mutation"),
    userMutations: session.userMutations + (source === "candidate" ? 1 : 0),
    assistantMutations: session.assistantMutations + (source === "assistant" ? 1 : 0),
    pendingProposal: null,
  };
}

export function undoToolSession(session: ToolSession): ToolSession {
  const previous = session.past.at(-1);
  if (!previous) return session;
  return {
    ...session,
    architecture: previous,
    past: session.past.slice(0, -1),
    future: [session.architecture, ...session.future],
    stateGeneration: session.stateGeneration + 1,
    activity: annotate(session.activity, session.architecture, previous, "candidate", "undo"),
    pendingProposal: null,
  };
}

export function redoToolSession(session: ToolSession): ToolSession {
  const next = session.future[0];
  if (!next) return session;
  return {
    ...session,
    architecture: next,
    future: session.future.slice(1),
    past: [...session.past, session.architecture],
    stateGeneration: session.stateGeneration + 1,
    activity: annotate(session.activity, session.architecture, next, "candidate", "redo"),
    pendingProposal: null,
  };
}

export function restoreToolSession(session: ToolSession): ToolSession {
  return {
    ...session,
    past: [],
    future: [],
    activeRequestId: null,
    requestEpoch: session.requestEpoch + 1,
    pendingProposal: null,
    consumedAuthorizationIds: session.consumedAuthorizationIds,
  };
}

function reject(session: ToolSession, code: string, error: string): ToolBatchResult {
  return { ok: false, code, error, session };
}

function requestIsCurrent(session: ToolSession, input: ToolBatchInput): ToolBatchResult | null {
  if (
    !session.activeRequestId
    || session.activeRequestId !== input.binding.requestId
    || input.binding.requestId !== input.activeRequestId
  ) {
    return reject(session, "stale-request", "The request is no longer active.");
  }
  if (input.binding.cancelled || session.cancelledRequestIds.includes(input.binding.requestId)) {
    return reject(session, "cancelled", "The request was cancelled.");
  }
  if ((input.binding.requestEpoch ?? 0) !== session.requestEpoch) {
    return reject(session, "stale-request", "The session was restored before this request finished.");
  }
  if (
    input.binding.attemptId !== session.attemptId
    || input.binding.mode !== session.mode
    || input.binding.interviewLocked !== session.interviewLocked
    || input.binding.reviewUnlocked !== session.reviewUnlocked
    || input.binding.stateGeneration !== session.stateGeneration
  ) {
    return reject(session, "stale-request", "The architecture session changed before this request finished.");
  }
  return null;
}

function flattenCalls(calls: ToolBatchInput["calls"]): { ok: true; calls: ArchitectureToolCall[] } | { ok: false; error: string } {
  const flattened: ArchitectureToolCall[] = [];
  for (const raw of calls) {
    if (raw.name === "replace_architecture") return { ok: false, error: "replace_architecture is not an available tool." };
    const parsed = parseArchitectureTool(raw);
    if (!parsed.ok) return parsed;
    if (parsed.call.name === "apply_architecture_changes") {
      flattened.push(...parsed.call.args.commands);
      continue;
    }
    flattened.push(parsed.call);
  }
  return { ok: true, calls: flattened };
}

function resolveCreated(value: string, createdId: string | null): string {
  return value === "$created" && createdId ? createdId : value;
}

function toCommand(call: MutationToolCall, createdId: string | null): ArchitectureCommand | { error: string } {
  switch (call.name) {
    case "add_component":
      return { type: "add_component", componentType: call.args.componentType, label: call.args.label };
    case "update_component":
      return {
        type: "update_component",
        nodeId: call.args.nodeId,
        label: call.args.label,
        config: call.args.replicas === undefined ? undefined : { replicas: call.args.replicas },
      };
    case "remove_component":
      return { type: "remove_component", nodeId: call.args.nodeId };
    case "connect_components":
      return {
        type: "connect_components",
        sourceId: resolveCreated(call.args.sourceId, createdId),
        targetId: resolveCreated(call.args.targetId, createdId),
        kind: call.args.kind,
      };
    case "disconnect_components":
      return { type: "disconnect_components", edgeId: call.args.edgeId };
    default:
      return { error: "Unsupported mutation" };
  }
}

function authorizeMutation(session: ToolSession, input: ToolBatchInput, calls: MutationToolCall[]): ToolBatchResult | null {
  if (input.caller === "candidate") return null;
  const authorization = input.authorization;
  if (!authorization) {
    if (input.proposal && input.caller === "model") {
      return {
        ok: false,
        code: "proposal",
        error: "A tutor recommendation stays a proposal until the candidate approves that exact change.",
        session: { ...session, pendingProposal: input.proposal },
      };
    }
    return reject(session, "unauthorized", "A candidate authorization envelope is required.");
  }
  if (session.consumedAuthorizationIds.includes(authorization.authorizationId)) {
    return reject(session, "replay", "That authorization was already used.");
  }
  if (
    authorization.attemptId !== session.attemptId
    || authorization.stateGeneration !== session.stateGeneration
    || authorization.mode !== session.mode
  ) {
    return reject(session, "unauthorized", "The authorization does not match the current session.");
  }
  const actual = calls.map((call) => operationFromCall(call));
  if (!operationsMatch(authorization.operations, actual)) {
    return reject(session, "unauthorized", "The requested change does not match the candidate authorization.");
  }
  return null;
}

function applyMutations(session: ToolSession, calls: MutationToolCall[], source: "candidate" | "assistant"): ToolBatchResult {
  let architecture = session.architecture;
  let createdId: string | null = null;
  for (const call of calls) {
    const command = toCommand(call, createdId);
    if ("error" in command) return reject(session, "invalid", command.error);
    const applied = applyCommand(architecture, command);
    if (!applied.ok) return reject(session, "invalid", applied.error ?? "Command failed");
    architecture = applied.architecture;
    if (call.name === "add_component" && applied.createdId) createdId = applied.createdId;
  }
  if (architecture === session.architecture) return { ok: true, session, result: { mutated: false } };
  return { ok: true, session: commitGraphChange(session, architecture, source), result: { mutated: true } };
}

function findScenarioTest(scenario: NonNullable<ToolSession["scenario"]>, testId: string): ScenarioTest | undefined {
  return [...scenario.publicTests, ...scenario.hiddenTests].find((test) => test.id === testId);
}

function runSimulationCall(session: ToolSession, input: ToolBatchInput, testId: string): ToolBatchResult {
  const scenario = session.scenario;
  if (!scenario) return reject(session, "invalid", "No scenario is active.");
  const test = findScenarioTest(scenario, testId);
  if (!test) return reject(session, "invalid", "Unknown test.");
  if (test.visibility === "hidden" && !session.reviewUnlocked) {
    return reject(session, "forbidden", "Hidden tests stay unavailable until review.");
  }
  if (input.caller !== "candidate") {
    const authorization = input.authorization;
    if (!authorization) return reject(session, "unauthorized", "A candidate request is required before this simulation.");
    if (session.consumedAuthorizationIds.includes(authorization.authorizationId)) {
      return reject(session, "replay", "That authorization was already used.");
    }
    const expected = [{ tool: "run_simulation", targets: [], parameters: { testId } }];
    if (
      authorization.attemptId !== session.attemptId
      || authorization.stateGeneration !== session.stateGeneration
      || authorization.mode !== session.mode
      || !operationsMatch(authorization.operations, expected)
    ) {
      return reject(session, "unauthorized", "The simulation request does not match the candidate authorization.");
    }
  }
  const outcome = evaluateScenarioTest(scenario, session.architecture, test, session.seed);
  const consumed = input.authorization
    ? [...session.consumedAuthorizationIds, input.authorization.authorizationId]
    : session.consumedAuthorizationIds;
  return {
    ok: true,
    session: {
      ...session,
      results: [...session.results.filter((result) => result.testId !== testId), outcome],
      evidenceKeys: {
        ...session.evidenceKeys,
        [testId]: evidenceIdentity(session.architecture, testId, session.seed, scenario.id),
      },
      consumedAuthorizationIds: consumed,
    },
    result: outcome,
  };
}

export function inspectWithTools(
  session: ToolSession,
  raw: { name: string; args: Record<string, unknown> },
): ToolBatchResult {
  if (raw.name === "inspect_hidden_tests" || raw.name === "replace_architecture") {
    return reject(session, "forbidden", "That tool is not available.");
  }
  const parsed = parseArchitectureTool(raw);
  if (!parsed.ok) return reject(session, "invalid", parsed.error);
  const call = parsed.call;
  if (call.name === "inspect_requirements") {
    const requirements = session.scenario?.requirements.map((item) => item.text) ?? [];
    return { ok: true, session, result: { requirements } };
  }
  if (call.name === "inspect_architecture") {
    return {
      ok: true,
      session,
      result: {
        revision: session.architecture.revision,
        stateGeneration: session.stateGeneration,
        nodes: session.architecture.nodes.map((node) => ({ id: node.id, type: node.type, label: node.label, config: node.config })),
        edges: session.architecture.edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target, kind: edge.kind })),
      },
    };
  }
  if (call.name === "inspect_component") {
    const node = session.architecture.nodes.find((item) => item.id === call.args.nodeId);
    if (!node) return reject(session, "invalid", "Component not found.");
    return { ok: true, session, result: node };
  }
  if (call.name === "list_supported_components" || call.name === "list_available_components") {
    return {
      ok: true,
      session,
      result: CATALOG.map((entry) => ({ type: entry.type, label: entry.label })),
    };
  }
  if (call.name === "inspect_simulation_results") {
    const context = {
      scenarioId: session.scenario?.id ?? null,
      seed: session.seed,
      architecture: session.architecture,
      scenario: session.scenario,
      evidenceKeys: session.evidenceKeys,
    };
    const visible = session.results.filter((result) => result.visibility !== "hidden" || session.reviewUnlocked);
    return {
      ok: true,
      session,
      result: visible.map((result) => ({
        testId: result.testId,
        name: result.name,
        passed: result.passed,
        stale: resultIsStale(result, context),
        throughput: result.simulation?.throughput ?? null,
        p95Ms: result.simulation?.p95Ms ?? null,
        errorRate: result.simulation?.errorRate ?? null,
      })),
    };
  }
  return reject(session, "invalid", "That tool is not a read.");
}

export function executeToolBatch(session: ToolSession, input: ToolBatchInput): ToolBatchResult {
  const stale = requestIsCurrent(session, input);
  if (stale) return stale;

  const flattened = flattenCalls(input.calls);
  if (!flattened.ok) return reject(session, "forbidden", flattened.error);
  if (flattened.calls.length === 0) return reject(session, "invalid", "No tool calls were provided.");

  if (flattened.calls.every((call) => isReadTool(call.name))) {
    const reads = flattened.calls.map((call) => inspectWithTools(session, call as { name: string; args: Record<string, unknown> }));
    const failed = reads.find((item) => !item.ok);
    if (failed && !failed.ok) return failed;
    return { ok: true, session, result: reads.map((item) => (item.ok ? item.result : null)) };
  }

  if (flattened.calls.length === 1 && flattened.calls[0]?.name === "run_simulation") {
    return runSimulationCall(session, input, flattened.calls[0].args.testId);
  }

  if (!flattened.calls.every((call) => isMutationTool(call.name) && call.name !== "apply_architecture_changes")) {
    return reject(session, "invalid", "A batch can contain only reads, one simulation, or architecture mutations.");
  }

  const mutations = flattened.calls as MutationToolCall[];
  const denied = authorizeMutation(session, input, mutations);
  if (denied) return denied;
  const applied = applyMutations(session, mutations, input.caller === "candidate" ? "candidate" : "assistant");
  if (!applied.ok) return applied;
  if (!input.authorization) return applied;
  return {
    ok: true,
    session: {
      ...applied.session,
      consumedAuthorizationIds: [...session.consumedAuthorizationIds, input.authorization.authorizationId],
    },
    result: applied.result,
  };
}
