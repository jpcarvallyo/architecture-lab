import { z } from "zod";
import { applyCommand } from "../domain/commands";
import { CATALOG, isComponentType } from "../domain/catalog";
import type { Architecture, ArchitectureCommand, ComponentType } from "../domain/types";
import type { Scenario } from "../scenarios/types";
import {
  explicitHelpRequest,
  interviewAssistanceReply,
  interviewMustNotAdvise,
  requestsAssistance,
  requestsSimulationEvidence,
  simulationEvidenceReply,
} from "./policy";
import type { TestOutcome } from "../grading/evaluate";
import { ADD_CLIENT_FOR_TRAFFIC, describeOutcome, NOTHING_TO_TEST, publicSimulationDiagnostic } from "../ui/workspace-evidence";
import { questionOrNegation } from "./authorization";

export const GENERIC_ASSISTANT_REPLY =
  "I can inspect the architecture or requirements, add a named component, connect named components, or change a replica count. Simulation numbers come only from the simulator.";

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
  if (/\bqueue\b/.test(lower) && !lower.includes("dead")) return "message-queue";
  const hit = CATALOG.find((entry) => lower.includes(entry.label.toLowerCase()) || lower.includes(entry.type));
  return hit?.type ?? null;
}

/** Offline interpreter. It only emits validated commands. It never invents simulation metrics. */
export function runOfflineAssistant(input: {
  message: string;
  architecture: Architecture;
  scenario: Scenario | null;
  mode: "guided" | "tutor" | "interview" | "sandbox" | "drill";
  reviewUnlocked?: boolean;
  tutorStep?: number;
  results?: TestOutcome[];
  testedArchitecture?: Architecture;
}): AssistantTurn {
  const message = input.message.trim();
  const assumptions: string[] = [];
  let architecture = input.architecture;
  let mutations = 0;

  if (/requirements|objective|what does the prompt require/i.test(message)) {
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

  if (/inspect (?:the )?architecture|show architecture/i.test(message)) {
    const nodes = architecture.nodes.map((node) => `${node.label} [${node.id}]`).join(", ") || "empty";
    return { reply: `Components: ${nodes}`, architecture, mutations, assumptions };
  }

  const inspectNamed = message.match(/^inspect\s+(.+)$/i);
  if (inspectNamed) {
    const named = inspectNamed[1]!.trim();
    const node = architecture.nodes.find((item) => item.label.toLowerCase() === named.toLowerCase() || item.type === named.toLowerCase());
    if (!node) {
      return { reply: `I could not find a component named ${named}.`, architecture, mutations, assumptions };
    }
    const connections = architecture.edges
      .filter((edge) => edge.source === node.id || edge.target === node.id)
      .map((edge) => {
        const otherId = edge.source === node.id ? edge.target : edge.source;
        const other = architecture.nodes.find((item) => item.id === otherId);
        return other?.label ?? otherId;
      });
    const linked = connections.length > 0 ? connections.join(", ") : "none";
    return {
      reply: `${node.label} is a ${CATALOG.find((entry) => entry.type === node.type)?.label ?? node.type} with ${node.config.replicas} replica${node.config.replicas === 1 ? "" : "s"}. Connected to: ${linked}.`,
      architecture,
      mutations,
      assumptions,
    };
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

  if (/connect/i.test(message) && !questionOrNegation(message)) {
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

  const interviewLocked = input.mode === "interview" && !input.reviewUnlocked;
  if (/does this design make sense/i.test(message)) {
    if (interviewLocked) {
      return { reply: interviewAssistanceReply(input.scenario), architecture, mutations, assumptions };
    }
    return {
      reply: designSenseReply(input.scenario, input.results ?? [], Boolean(input.reviewUnlocked), input.testedArchitecture),
      architecture,
      mutations,
      assumptions,
    };
  }
  if (requestsSimulationEvidence(message)) {
    const latest = [...(input.results ?? [])].reverse().find((result) => result.visibility !== "hidden" || input.reviewUnlocked) ?? null;
    return {
      reply: simulationEvidenceReply(
        latest
          ? {
              name: latest.name,
              passed: latest.passed,
              throughput: latest.simulation?.throughput ?? null,
              p95Ms: latest.simulation?.p95Ms ?? null,
              errorRate: latest.simulation?.errorRate ?? null,
              diagnostic: publicSimulationDiagnostic(latest.simulation, latest.diagnostics, interviewLocked),
              failedChecks: latest.checks.filter((check) => !check.passed).map((check) => check.label),
            }
          : null,
      ),
      architecture,
      mutations,
      assumptions,
    };
  }
  if (interviewLocked && (requestsAssistance(message) || interviewMustNotAdvise(message))) {
    return { reply: interviewAssistanceReply(input.scenario), architecture, mutations, assumptions };
  }

  if (!interviewLocked && (requestsAssistance(message) || /hint|explain|why|stuck/i.test(message))) {
    return {
      reply: tutorReply(input.scenario, architecture, message, input.tutorStep ?? 0),
      architecture,
      mutations,
      assumptions,
    };
  }

  return {
    reply: GENERIC_ASSISTANT_REPLY,
    architecture,
    mutations,
    assumptions,
  };
}

function designSenseReply(scenario: Scenario | null, results: TestOutcome[], reviewUnlocked: boolean, architecture: Architecture | undefined): string {
  const visible = results.filter((result) => result.visibility !== "hidden" || reviewUnlocked);
  const latest = visible.at(-1) ?? null;
  if (!latest) return "No simulation results yet. Run a public test, then ask whether the design makes sense.";
  if (!scenario) return `${latest.name} ${latest.passed ? "passed" : "failed"}. Which requirement should this design satisfy?`;
  const described = describeOutcome(latest, scenario, false, architecture);
  if (described.heading === NOTHING_TO_TEST) return `${NOTHING_TO_TEST}.`;
  if (described.heading === ADD_CLIENT_FOR_TRAFFIC) return ADD_CLIENT_FOR_TRAFFIC;
  if (latest.passed) {
    return `${latest.name} met the public checks. Which requirement should this design satisfy next?`;
  }
  const failedRequirements = [...new Set(latest.checks.filter((check) => !check.passed).map((check) => {
    return scenario.requirements.find((requirement) => requirement.id === check.requirementId)?.text ?? check.label;
  }))];
  const unmet = failedRequirements.length > 0 ? failedRequirements.join(" ") : "A public requirement is not met.";
  return `Not met: ${unmet} Main cause: ${described.body} Which requirement should this placement satisfy?`;
}

function tutorReply(
  scenario: Scenario | null,
  architecture: Architecture,
  message: string,
  tutorStep: number,
): string {
  const note = scenario?.teachingNotes[0];
  const placed = architecture.nodes.map((node) => node.label).join(", ") || "no components yet";
  const requirement = scenario?.requirements[0]?.text ?? "the requirement you are designing for";
  const step = explicitHelpRequest(message) || /\bstuck\b/i.test(message) ? 4 : Math.min(tutorStep, 4);
  if (step <= 0) {
    return `You asked about this design: ${placed}. Which requirement should this placement satisfy: ${requirement}`;
  }
  if (step === 1) {
    return note
      ? `Constraint: ${note.constraint}`
      : `Constraint: ${requirement}`;
  }
  if (step === 2) {
    return note ? `Pattern: ${note.pattern}` : "Name the pattern you think this placement is using, then we can compare it with the requirement.";
  }
  if (step === 3) {
    return note
      ? `Trade-off: ${note.newProblems} Contrast: ${note.contrast}`
      : "A stronger component can hide a bottleneck somewhere else. What gets worse if this placement stays?";
  }
  const recommendation = note
    ? `${note.practice} A concrete direction: ${note.pattern}`
    : "Add the component that owns the missing responsibility, then connect it only where the request actually flows.";
  return `Recommendation: ${recommendation}`;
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
