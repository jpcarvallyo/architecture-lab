import { CATALOG, catalogEntry, isComponentType } from "../domain/catalog";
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
  return message.trim().replace(/^please,?\s+/i, "").replace(/[.!]+$/g, "").trim();
}

export function questionOrNegation(message: string): boolean {
  const text = commandText(message);
  return /[?]/.test(text)
    || /^(should|can|could|would|may|is|are|do|does|did|will|what|why|how)\b/i.test(text)
    || /\b(don't|do not|dont|never|not)\b/i.test(text);
}

function uncertainIntent(message: string): boolean {
  return questionOrNegation(message);
}

function unsupportedInstruction(message: string): boolean {
  const text = commandText(message);
  const withoutBetween = text.replace(/\bbetween\b[\s\S]+$/i, "");
  return /\b(or|if|unless|when|once|later|then|after|before)\b/i.test(text)
    || /\b(and then|and also)\b/i.test(text)
    || (/\band\b/i.test(withoutBetween) && !/^connect\b.+\bto\b/i.test(text));
}

function exactComponentType(phrase: string): ComponentType | null {
  const lower = phrase.trim().toLowerCase();
  if (lower === "queue") return "message-queue";
  const hit = CATALOG.find((entry) => entry.label.toLowerCase() === lower || entry.type === lower);
  return hit?.type ?? null;
}

function exactNodes(architecture: Architecture, phrase: string): ArchitectureNode[] {
  const lower = phrase.trim().toLowerCase();
  if (!lower) return [];
  const byLabel = architecture.nodes.filter((node) => node.label.toLowerCase() === lower);
  if (byLabel.length > 0) return byLabel;
  return architecture.nodes.filter((node) => node.type === lower);
}

function resolveExactNode(architecture: Architecture, phrase: string): ArchitectureNode | "ambiguous" | null {
  const matches = exactNodes(architecture, phrase);
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) return "ambiguous";
  return null;
}

function clarify(reply: string): CandidatePlan {
  return { kind: "clarify", reply };
}

function clarifyMutation(): CandidatePlan {
  return clarify("Say one complete change with an exact component, target, and setting. I will not infer the rest.");
}

function directlyConnected(architecture: Architecture, leftId: string, rightId: string): boolean {
  return architecture.edges.some((edge) =>
    (edge.source === leftId && edge.target === rightId) || (edge.source === rightId && edge.target === leftId),
  );
}

function replicaCount(raw: string): number | "range" {
  const count = Number(raw);
  if (!Number.isInteger(count) || count < 1 || count > 500) return "range";
  return count;
}

function looksLikeMutation(message: string): boolean {
  return /^(add|connect|remove|delete|set|increase|clone)\b/i.test(message.trim())
    || /\b(replicas|worker count|more reliable|make this)\b/i.test(message);
}

export function planCandidateMutation(message: string, architecture: Architecture, mode: InterviewMode): CandidatePlan {
  const text = commandText(message);
  const mutationLike = looksLikeMutation(text) || /^add\b/i.test(text) || /\b(replica|connect|remove|delete)\b/i.test(text);
  if (!mutationLike) return { kind: "none" };
  if (uncertainIntent(message)) return { kind: "none" };

  const betweenAdd = text.match(/^add(?:\s+(?:a|an))?\s+(.+?)\s+between\s+(.+?)\s+and\s+(.+)$/i);
  const plainAdd = text.match(/^add(?:\s+(?:a|an))?\s+(.+)$/i);
  if (/^add\b/i.test(text)) {
    const componentPhrase = betweenAdd?.[1] ?? plainAdd?.[1] ?? "";
    const type = exactComponentType(componentPhrase);
    if (!type || !isComponentType(type)) {
      return clarify('The component type was missing or not exact. Use "Add <component>".');
    }
    const label = catalogEntry(type).label;
    const calls: MutationToolCall[] = [{ name: "add_component", args: { componentType: type } }];
    let reply = `Added ${label}. I did not change anything you did not ask for.`;
    if (betweenAdd) {
      const leftName = betweenAdd[2] ?? "";
      const rightName = betweenAdd[3] ?? "";
      const left = resolveExactNode(architecture, leftName);
      const right = resolveExactNode(architecture, rightName);
      if (!left || left === "ambiguous" || !right || right === "ambiguous") {
        return clarify('Both existing components were not named exactly. Use "Add <component> between <component> and <component>".');
      }
      calls.push({ name: "connect_components", args: { sourceId: left.id, targetId: "$created", kind: "sync" } });
      calls.push({ name: "connect_components", args: { sourceId: "$created", targetId: right.id, kind: "sync" } });
      reply = `Added ${label} between ${left.label} and ${right.label} using sync connections, the same default as the Connect button.`;
      if (directlyConnected(architecture, left.id, right.id)) {
        reply += ` ${left.label} and ${right.label} were already connected directly, so that connection was kept.`;
      }
    } else if (!plainAdd) {
      return clarify('The component to add was missing. Use "Add <component>".');
    }
    return {
      kind: "mutate",
      calls,
      operations: calls.map(operationFromCall),
      reply,
    };
  }

  const replicaOn = text.match(/^set\s+(\d+)\s+replicas\s+on\s+(.+)$/i);
  const replicaTo = text.match(/^set\s+(.+?)\s+to\s+(\d+)\s+replicas$/i);
  const replicaNamed = text.match(/^set\s+(.+?)\s+replicas\s+to\s+(\d+)$/i);
  if (/^set\b/i.test(text) || /\breplicas\b/i.test(text)) {
    const countRaw = replicaOn?.[1] ?? replicaTo?.[2] ?? replicaNamed?.[2];
    const targetPhrase = replicaOn?.[2] ?? replicaTo?.[1] ?? replicaNamed?.[1];
    if (!countRaw || !targetPhrase) {
      return clarify('The replica count or component was missing. Use "Set 4 replicas on <component>".');
    }
    const count = replicaCount(countRaw);
    if (count === "range") return clarify("Replicas can be 1 to 500.");
    const target = resolveExactNode(architecture, targetPhrase);
    if (!target || target === "ambiguous") {
      return clarify('The component was missing or not exact. Use "Set 4 replicas on <component>".');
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
    const kindSuffix = text.match(/^(connect\s+.+\s+to\s+.+)\s+(async|sync)$/i);
    const connectText = kindSuffix?.[1] ?? text;
    const kind = kindSuffix?.[2]?.toLowerCase() === "async" ? "async" : "sync";
    const directed = connectText.match(/^connect\s+(.+?)\s+to\s+(.+)$/i);
    if (!directed) return clarify('The connection direction was missing. Use "Connect <component> to <component>".');
    const source = resolveExactNode(architecture, directed[1] ?? "");
    const target = resolveExactNode(architecture, directed[2] ?? "");
    if (!source || source === "ambiguous" || !target || target === "ambiguous" || source.id === target.id) {
      return clarify('Both components were not named exactly. Use "Connect <component> to <component>".');
    }
    const call: MutationToolCall = {
      name: "connect_components",
      args: { sourceId: source.id, targetId: target.id, kind },
    };
    return {
      kind: "mutate",
      calls: [call],
      operations: [operationFromCall(call)],
      reply: `Connected ${source.label} to ${target.label} with ${kind === "async" ? "an" : "a"} ${kind} connection.`,
    };
  }

  const removal = text.match(/^(?:remove|delete)\s+(.+)$/i);
  if (removal) {
    const target = resolveExactNode(architecture, removal[1] ?? "");
    if (!target || target === "ambiguous") {
      return clarify('The component to remove was missing or not exact. Use "Remove <component>".');
    }
    const call: MutationToolCall = { name: "remove_component", args: { nodeId: target.id } };
    return {
      kind: "mutate",
      calls: [call],
      operations: [operationFromCall(call)],
      reply: `Removed ${target.label}.`,
    };
  }

  if (mode === "interview" || looksLikeMutation(text)) return clarifyMutation();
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
