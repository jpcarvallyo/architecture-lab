import { CATALOG, isComponentType } from "../domain/catalog";
import type { Architecture, ComponentType } from "../domain/types";
import type { InterviewMode } from "../domain/types";
import { createId } from "../domain/ids";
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

function findByLabel(architecture: Architecture, text: string) {
  const lower = text.toLowerCase();
  return architecture.nodes.find((node) => lower.includes(node.label.toLowerCase()) || lower.includes(node.type));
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
  const text = message.trim();
  if (!looksLikeMutation(text) && !/^add /i.test(text)) return { kind: "none" };

  const addMatch = text.match(/add (?:a |an )?(.+?)(?: between| in front| before| after|$)/i);
  if (/^add /i.test(text) && addMatch) {
    const type = matchType(addMatch[1] ?? text);
    if (!type || !isComponentType(type)) {
      return { kind: "clarify", reply: "Name the component type explicitly. I will not choose a component for you." };
    }
    const calls: MutationToolCall[] = [{ name: "add_component", args: { componentType: type } }];
    const between = text.match(/between (.+?) and (.+)/i);
    if (between) {
      const left = findByLabel(architecture, between[1] ?? "");
      const right = findByLabel(architecture, between[2] ?? "");
      if (!left || !right) {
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

  const replicaMatch = text.match(/(\d+)\s*(?:workers|replicas|worker count)/i) ?? text.match(/from \d+ to (\d+)/i);
  if (/replica|worker count|increase|set/i.test(text) && replicaMatch) {
    const count = Number(replicaMatch[1]);
    const target = findByLabel(architecture, text) ?? architecture.nodes.find((node) => node.type === "worker" || node.type === "agent-harness");
    if (!target) return { kind: "clarify", reply: "Name the existing component whose replica count should change." };
    const call: MutationToolCall = { name: "update_component", args: { nodeId: target.id, replicas: count } };
    return {
      kind: "mutate",
      calls: [call],
      operations: [operationFromCall(call)],
      reply: `Set ${target.label} replicas to ${count}.`,
    };
  }

  if (/^connect\b/i.test(text)) {
    const named = architecture.nodes.filter((node) => text.toLowerCase().includes(node.label.toLowerCase()) || text.toLowerCase().includes(node.type));
    if (named.length < 2) {
      return { kind: "clarify", reply: "Name both components to connect. I will not guess the topology." };
    }
    const call: MutationToolCall = {
      name: "connect_components",
      args: { sourceId: named[0]!.id, targetId: named[1]!.id, kind: /async|queue/i.test(text) ? "async" : "sync" },
    };
    return {
      kind: "mutate",
      calls: [call],
      operations: [operationFromCall(call)],
      reply: `Connected ${named[0]!.label} to ${named[1]!.label}.`,
    };
  }

  if (/^(remove|delete)\b/i.test(text)) {
    const target = findByLabel(architecture, text);
    if (!target) return { kind: "clarify", reply: "Name the existing component to remove." };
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
