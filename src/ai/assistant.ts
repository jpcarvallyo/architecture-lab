import { z } from "zod";
import { applyCommand } from "../domain/commands";
import { CATALOG, isComponentType } from "../domain/catalog";
import type { Architecture, ArchitectureCommand, ComponentType } from "../domain/types";
import type { Scenario } from "../scenarios/types";

export const assistantToolSchema = z.discriminatedUnion("name", [
  z.object({ name: z.literal("inspect_architecture"), args: z.object({}).strict() }),
  z.object({ name: z.literal("inspect_requirements"), args: z.object({}).strict() }),
  z.object({
    name: z.literal("add_component"),
    args: z.object({ componentType: z.string(), label: z.string().optional() }).strict(),
  }),
  z.object({
    name: z.literal("update_component"),
    args: z.object({ nodeId: z.string(), replicas: z.number().optional(), label: z.string().optional() }).strict(),
  }),
  z.object({ name: z.literal("remove_component"), args: z.object({ nodeId: z.string() }).strict() }),
  z.object({
    name: z.literal("connect_components"),
    args: z.object({ sourceId: z.string(), targetId: z.string(), kind: z.enum(["sync", "async"]).optional() }).strict(),
  }),
  z.object({ name: z.literal("disconnect_components"), args: z.object({ edgeId: z.string() }).strict() }),
  z.object({ name: z.literal("inspect_component"), args: z.object({ nodeId: z.string() }).strict() }),
  z.object({ name: z.literal("list_supported_components"), args: z.object({}).strict() }),
]);

export interface AssistantTurn {
  reply: string;
  architecture: Architecture;
  mutations: number;
  assumptions: string[];
}

function findByLabel(architecture: Architecture, text: string) {
  const lower = text.toLowerCase();
  return architecture.nodes.find((node) => lower.includes(node.label.toLowerCase()) || lower.includes(node.type));
}

function matchType(text: string): ComponentType | null {
  const lower = text.toLowerCase();
  const hit = CATALOG.find((entry) => lower.includes(entry.label.toLowerCase()) || lower.includes(entry.type));
  return hit?.type ?? null;
}

/** Offline interpreter. It only emits validated commands. It never invents simulation metrics. */
export function runOfflineAssistant(input: {
  message: string;
  architecture: Architecture;
  scenario: Scenario | null;
  mode: "guided" | "interview" | "sandbox" | "drill";
}): AssistantTurn {
  const message = input.message.trim();
  const assumptions: string[] = [];
  let architecture = input.architecture;
  let mutations = 0;

  if (/requirements|objective/i.test(message)) {
    const text = input.scenario
      ? input.scenario.requirements.map((requirement) => `- ${requirement.text}`).join("\n")
      : "Sandbox mode has no scenario requirements.";
    return { reply: text, architecture, mutations, assumptions };
  }

  if (/list .*components|supported components/i.test(message)) {
    return {
      reply: CATALOG.map((entry) => `${entry.label} (${entry.type})`).join(", "),
      architecture,
      mutations,
      assumptions,
    };
  }

  if (/inspect architecture|show architecture/i.test(message)) {
    const nodes = architecture.nodes.map((node) => `${node.label} [${node.id}]`).join(", ") || "empty";
    return { reply: `Components: ${nodes}`, architecture, mutations, assumptions };
  }

  const addMatch = message.match(/add (?:a |an )?(.+?)(?: between| in front| before| after|$)/i);
  if (/^add /i.test(message) && addMatch) {
    const type = matchType(addMatch[1] ?? message);
    if (!type || !isComponentType(type)) {
      return { reply: "I could not match that request to a supported component. Name the component type explicitly.", architecture, mutations, assumptions };
    }
    if (input.mode === "interview") {
      assumptions.push(`Interpreted the request as adding ${type}. Placement and connections still need your direction.`);
    }
    const result = applyCommand(architecture, { type: "add_component", componentType: type });
    if (!result.ok) return { reply: result.error ?? "Add failed", architecture, mutations, assumptions };
    architecture = result.architecture;
    mutations += 1;

    const between = message.match(/between (.+?) and (.+)/i);
    if (between && result.createdId) {
      const left = findByLabel(architecture, between[1] ?? "");
      const right = findByLabel(input.architecture, between[2] ?? "");
      if (left && right) {
        const first = applyCommand(architecture, { type: "connect_components", sourceId: left.id, targetId: result.createdId, kind: "async" });
        if (first.ok) architecture = first.architecture;
        const second = applyCommand(architecture, { type: "connect_components", sourceId: result.createdId, targetId: right.id, kind: "async" });
        if (second.ok) architecture = second.architecture;
        mutations += 1;
      } else {
        assumptions.push("I added the component but could not identify both neighbors, so I did not connect it.");
      }
    }
    return {
      reply: `Added ${type}.${assumptions.length ? ` Assumptions: ${assumptions.join(" ")}` : ""} I did not change anything you did not ask for.`,
      architecture,
      mutations,
      assumptions,
    };
  }

  const replicaMatch = message.match(/(\d+)\s*(?:workers|replicas|worker count)/i) ?? message.match(/from \d+ to (\d+)/i);
  if (/replica|worker count|increase|set/i.test(message) && replicaMatch) {
    const count = Number(replicaMatch[1]);
    const target = findByLabel(architecture, message) ?? architecture.nodes.find((node) => node.type === "worker" || node.type === "agent-harness");
    if (!target) return { reply: "I need an existing component to update.", architecture, mutations, assumptions };
    const command: ArchitectureCommand = { type: "update_component", nodeId: target.id, config: { replicas: count } };
    const result = applyCommand(architecture, command);
    if (!result.ok) return { reply: result.error ?? "Update failed", architecture, mutations, assumptions };
    return { reply: `Set ${target.label} replicas to ${count}.`, architecture: result.architecture, mutations: 1, assumptions };
  }

  if (/connect/i.test(message)) {
    const parts = architecture.nodes;
    if (parts.length < 2) return { reply: "Add at least two components before connecting them.", architecture, mutations, assumptions };
    assumptions.push("Connected the two most recently discussed components only if you named them.");
    const named = parts.filter((node) => message.toLowerCase().includes(node.label.toLowerCase()) || message.toLowerCase().includes(node.type));
    if (named.length < 2) {
      return { reply: "Name both components to connect. I will not guess the topology in interview mode.", architecture, mutations, assumptions };
    }
    const result = applyCommand(architecture, {
      type: "connect_components",
      sourceId: named[0]!.id,
      targetId: named[1]!.id,
      kind: /async|queue/i.test(message) ? "async" : "sync",
    });
    if (!result.ok) return { reply: result.error ?? "Connect failed", architecture, mutations, assumptions };
    return { reply: `Connected ${named[0]!.label} to ${named[1]!.label}.`, architecture: result.architecture, mutations: 1, assumptions };
  }

  if (input.mode === "interview" && /design|solve|best architecture|what should i/i.test(message)) {
    return {
      reply: "Interview mode follows your decisions. Tell me the change you want, or ask what a requirement constrains. I will not propose the full design.",
      architecture,
      mutations,
      assumptions,
    };
  }

  if (input.mode === "guided" && /hint|explain|why/i.test(message)) {
    const note = input.scenario?.teachingNotes[0];
    if (!note) return { reply: "No teaching note is attached to this workspace.", architecture, mutations, assumptions };
    return {
      reply: [
        `Constraint: ${note.constraint}`,
        `Why it fails: ${note.failure}`,
        `Pattern: ${note.pattern}`,
        `New problems: ${note.newProblems}`,
        `When not to use it: ${note.inappropriateWhen}`,
        `Contrast: ${note.contrast}`,
        `Your turn: ${note.practice}`,
      ].join("\n"),
      architecture,
      mutations,
      assumptions,
    };
  }

  return {
    reply: "I can inspect the architecture or requirements, add a named component, connect named components, or change a replica count. Simulation numbers come only from the simulator.",
    architecture,
    mutations,
    assumptions,
  };
}

export interface ProviderAdapter {
  id: "openai-compatible" | "anthropic" | "gemini" | "ollama";
  label: string;
}

export const PROVIDER_ADAPTERS: ProviderAdapter[] = [
  { id: "openai-compatible", label: "OpenAI-compatible" },
  { id: "anthropic", label: "Anthropic" },
  { id: "gemini", label: "Gemini" },
  { id: "ollama", label: "Ollama" },
];
