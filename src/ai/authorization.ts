import { CATALOG, isComponentType } from "../domain/catalog";
import type { Architecture, ArchitectureNode, ComponentType } from "../domain/types";
import type { InterviewMode } from "../domain/types";
import { createId } from "../domain/ids";
import type { Scenario } from "../scenarios/types";
import type { MutationToolCall } from "./tools";

export interface AuthorizationTarget {
  kind: "node" | "edge" | "created";
  id: string;
}

export interface AuthorizedOperation {
  tool: string;
  targets: AuthorizationTarget[];
  parameters: Record<string, unknown>;
}

export interface CandidateAuthorization {
  authorizationId: string;
  attemptId: string;
  stateGeneration: number;
  source: "candidate-command" | "candidate-approval";
  mode: InterviewMode;
  operations: AuthorizedOperation[];
}

export type CandidatePlan =
  | { kind: "mutate"; operations: AuthorizedOperation[]; calls: MutationToolCall[]; reply: string }
  | { kind: "clarify"; reply: string }
  | { kind: "none" };

export type SimulationPlan =
  | { kind: "run"; testId: string }
  | { kind: "clarify"; reply: string }
  | { kind: "none" };

export function createCandidateAuthorization(
  input: Omit<CandidateAuthorization, "authorizationId"> & { authorizationId?: string },
): CandidateAuthorization {
  return {
    authorizationId: input.authorizationId ?? createId("auth"),
    attemptId: input.attemptId,
    stateGeneration: input.stateGeneration,
    source: input.source,
    mode: input.mode,
    operations: input.operations,
  };
}

export function operationFromCall(call: MutationToolCall | { name: string; args: Record<string, unknown> }): AuthorizedOperation {
  const args = call.args as Record<string, unknown>;
  const targets: AuthorizationTarget[] = [];
  if (typeof args.nodeId === "string") targets.push({ kind: "node", id: args.nodeId });
  if (typeof args.edgeId === "string") targets.push({ kind: "edge", id: args.edgeId });
  if (typeof args.sourceId === "string") targets.push({ kind: args.sourceId === "$created" ? "created" : "node", id: args.sourceId });
  if (typeof args.targetId === "string") targets.push({ kind: args.targetId === "$created" ? "created" : "node", id: args.targetId });
  return { tool: call.name, targets, parameters: { ...args } };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function operationsMatch(expected: AuthorizedOperation[], actual: AuthorizedOperation[]): boolean {
  if (expected.length !== actual.length) return false;
  return expected.every((operation, index) => {
    const other = actual[index]!;
    return operation.tool === other.tool
      && canonical(operation.parameters) === canonical(other.parameters)
      && canonical(operation.targets) === canonical(other.targets);
  });
}

function commandText(message: string): string {
  return message.trim().replace(/[.!]+$/g, "").trim();
}

function uncertainIntent(message: string): boolean {
  const text = commandText(message);
  return /[?]/.test(text)
    || /^(should|can|could|would|may|is|are|do|does|did|will|what|why|how)\b/i.test(text)
    || /\b(don't|do not|dont|never|not)\b/i.test(text);
}

function unsupportedInstruction(message: string): boolean {
  const text = commandText(message);
  const withoutBetween = text.replace(/\bbetween\b[\s\S]+$/i, "");
  return /\b(or|if|unless|when|once|later|then|after|before)\b/i.test(text)
    || /\b(and then|and also)\b/i.test(text)
    || (/\band\b/i.test(withoutBetween) && !/^connect\b.+\bto\b/i.test(text));
}

function namedComponentTypes(phrase: string): ComponentType[] {
  const lower = phrase.toLowerCase();
  const found = new Set<ComponentType>();
  if (/\bqueue\b/.test(lower) && !lower.includes("dead")) found.add("message-queue");
  for (const entry of CATALOG) {
    if (lower.includes(entry.label.toLowerCase()) || lower.includes(entry.type)) found.add(entry.type);
  }
  return [...found];
}

function namedNodes(architecture: Architecture, phrase: string): ArchitectureNode[] {
  const lower = phrase.trim().toLowerCase();
  if (!lower) return [];
  const byLabel = architecture.nodes.filter((node) => lower === node.label.toLowerCase() || lower.includes(node.label.toLowerCase()));
  if (byLabel.length > 0) return byLabel;
  return architecture.nodes.filter((node) => lower === node.type || lower.includes(node.type));
}

function resolveNamedNode(architecture: Architecture, phrase: string): ArchitectureNode | "ambiguous" | null {
  const matches = namedNodes(architecture, phrase);
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) return "ambiguous";
  return null;
}

function matchType(text: string): ComponentType | null {
  const lower = text.toLowerCase();
  if (/\bqueue\b/.test(lower) && !lower.includes("dead")) return "message-queue";
  const hit = CATALOG.find((entry) => lower.includes(entry.label.toLowerCase()) || lower.includes(entry.type));
  return hit?.type ?? null;
}

function looksLikeMutation(message: string): boolean {
  return /^(add|connect|remove|delete|set|increase|clone)\b/i.test(message.trim())
    || /\b(replicas|worker count|more reliable|make this)\b/i.test(message);
}

export function planCandidateMutation(message: string, architecture: Architecture, mode: InterviewMode): CandidatePlan {
  const text = commandText(message);
  const mutationLike = looksLikeMutation(text) || /^add /i.test(text) || /\b(replica|connect|remove|delete)\b/i.test(text);
  if (!mutationLike) return { kind: "none" };
  if (uncertainIntent(text)) {
    return { kind: "clarify", reply: "That request is a question or a negation. Say the exact change if you want me to apply it." };
  }
  if (unsupportedInstruction(text)) {
    return { kind: "clarify", reply: "That instruction is alternative, conditional, or compound. Say one exact change if you want me to apply it." };
  }

  const addMatch = text.match(/^add (?:a |an )?(.+?)(?: between| in front| before| after|$)/i);
  if (/^add /i.test(text) && addMatch) {
    const namedTypes = namedComponentTypes(addMatch[1] ?? text);
    const type = namedTypes.length === 1 ? namedTypes[0]! : matchType(addMatch[1] ?? text);
    if (namedTypes.length !== 1 || !type || !isComponentType(type)) {
      return { kind: "clarify", reply: "Name the component type explicitly. I will not choose a component for you." };
    }
    const calls: MutationToolCall[] = [{ name: "add_component", args: { componentType: type } }];
    const between = text.match(/between (.+?) and (.+)/i);
    if (between) {
      const left = resolveNamedNode(architecture, between[1] ?? "");
      const right = resolveNamedNode(architecture, between[2] ?? "");
      if (!left || left === "ambiguous" || !right || right === "ambiguous") {
        return { kind: "clarify", reply: "Name both existing components if this new component should sit between them." };
      }
      calls.push({ name: "connect_components", args: { sourceId: left.id, targetId: "$created", kind: "async" } });
      calls.push({ name: "connect_components", args: { sourceId: "$created", targetId: right.id, kind: "async" } });
    }
    return {
      kind: "mutate",
      calls,
      operations: calls.map(operationFromCall),
      reply: `Added ${type}. I did not change anything you did not ask for.`,
    };
  }

  const replicaCounts = [...text.matchAll(/(\d+)\s*(?:workers|replicas|worker count)/gi)];
  const replicaMatch = replicaCounts.length === 1
    ? replicaCounts[0]
    : text.match(/from \d+ to (\d+)/i);
  if (/replica|worker count|increase|set/i.test(text) && replicaMatch) {
    if (replicaCounts.length > 1) {
      return { kind: "clarify", reply: "Name one replica count. I will not choose between alternatives." };
    }
    const count = Number(replicaMatch[1]);
    const target = resolveNamedNode(architecture, text);
    if (!target || target === "ambiguous") {
      return { kind: "clarify", reply: "Name the existing component whose replica count should change." };
    }
    const call: MutationToolCall = { name: "update_component", args: { nodeId: target.id, replicas: count } };
    return {
      kind: "mutate",
      calls: [call],
      operations: [operationFromCall(call)],
      reply: `Set ${target.label} replicas to ${count}.`,
    };
  }

  if (/^connect\b/i.test(text)) {
    const directed = text.match(/^connect\s+(.+?)\s+to\s+(.+)$/i);
    if (!directed) {
      return { kind: "clarify", reply: "Name the connection as source to target. I will not infer direction from the canvas." };
    }
    const source = resolveNamedNode(architecture, directed[1] ?? "");
    const target = resolveNamedNode(architecture, directed[2] ?? "");
    if (!source || source === "ambiguous" || !target || target === "ambiguous" || source.id === target.id) {
      return { kind: "clarify", reply: "Name both components to connect. I will not guess the topology." };
    }
    const call: MutationToolCall = {
      name: "connect_components",
      args: { sourceId: source.id, targetId: target.id, kind: /async|queue/i.test(text) ? "async" : "sync" },
    };
    return {
      kind: "mutate",
      calls: [call],
      operations: [operationFromCall(call)],
      reply: `Connected ${source.label} to ${target.label}.`,
    };
  }

  if (/^(remove|delete)\b/i.test(text)) {
    const target = resolveNamedNode(architecture, text.replace(/^(remove|delete)\s+/i, ""));
    if (!target || target === "ambiguous") return { kind: "clarify", reply: "Name the existing component to remove." };
    const call: MutationToolCall = { name: "remove_component", args: { nodeId: target.id } };
    return {
      kind: "mutate",
      calls: [call],
      operations: [operationFromCall(call)],
      reply: `Removed ${target.label}.`,
    };
  }

  if (mode === "interview" || looksLikeMutation(text)) {
    return { kind: "clarify", reply: "Tell me the exact component, connection, or setting to change. I will not infer a design change." };
  }
  return { kind: "none" };
}

export function planCandidateSimulation(message: string, scenario: Scenario | null): SimulationPlan {
  const text = commandText(message);
  if (!/\b(run|simulate|simulation)\b/i.test(text)) return { kind: "none" };
  if (!scenario) {
    return { kind: "clarify", reply: "Name the public test to run. I will not choose a simulation for you." };
  }
  if (uncertainIntent(text) || unsupportedInstruction(text) || !/^(run|simulate)\b/i.test(text)) {
    return { kind: "clarify", reply: "Say the exact public test to run, for example Run the Normal load test." };
  }
  const named = text
    .replace(/^(run|simulate)\s+/i, "")
    .replace(/^the\s+/i, "")
    .replace(/\s+test$/i, "")
    .trim()
    .toLowerCase();
  const matches = scenario.publicTests.filter((test) => test.name.toLowerCase() === named || test.id.toLowerCase() === named);
  if (matches.length !== 1) {
    return { kind: "clarify", reply: "Name one public test exactly. I will not choose which simulation to run." };
  }
  return { kind: "run", testId: matches[0]!.id };
}
