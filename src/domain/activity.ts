import type { InterviewMode } from "./types";
import type { Architecture, ArchitectureEdge, ArchitectureNode } from "./types";
import type { Scenario } from "../scenarios/types";

export type ActivitySource = "candidate" | "assistant";
export type ActivityKind = "mutation" | "undo" | "redo";
export type AnnotationKind = "added" | "updated" | "removed" | "connected" | "disconnected";

export interface ActivityLine {
  kind: AnnotationKind;
  text: string;
  nodeIds: string[];
}

export interface ActivityEntry {
  id: string;
  revision: number;
  source: ActivitySource;
  kind: ActivityKind;
  summary: string;
  lines: ActivityLine[];
  grouped: boolean;
  newNodeIds: string[];
  changedNodeIds: string[];
}

function nodeSignature(node: ArchitectureNode): string {
  return JSON.stringify({
    label: node.label,
    type: node.type,
    config: node.config,
    trustZone: node.trustZone,
    tenantScope: node.tenantScope,
    dataOwner: node.dataOwner,
    groupId: node.groupId,
  });
}

function edgeSignature(edge: ArchitectureEdge): string {
  return JSON.stringify({
    source: edge.source,
    target: edge.target,
    kind: edge.kind,
    label: edge.label,
    boundary: edge.boundary,
  });
}

function labelOf(architecture: Architecture, nodeId: string): string {
  return architecture.nodes.find((node) => node.id === nodeId)?.label ?? "a component";
}

export function activityFromCommit(input: {
  before: Architecture;
  after: Architecture;
  source: ActivitySource;
  kind: ActivityKind;
}): ActivityEntry | null {
  const beforeNodes = new Map(input.before.nodes.map((node) => [node.id, node]));
  const afterNodes = new Map(input.after.nodes.map((node) => [node.id, node]));
  const lines: ActivityLine[] = [];
  const newNodeIds: string[] = [];
  const changedNodeIds: string[] = [];

  for (const node of input.after.nodes) {
    const previous = beforeNodes.get(node.id);
    if (!previous) {
      lines.push({ kind: "added", text: `Added ${node.label}`, nodeIds: [node.id] });
      newNodeIds.push(node.id);
      continue;
    }
    if (nodeSignature(previous) !== nodeSignature(node)) {
      lines.push({ kind: "updated", text: `Updated ${node.label}`, nodeIds: [node.id] });
      changedNodeIds.push(node.id);
    }
  }

  for (const node of input.before.nodes) {
    if (!afterNodes.has(node.id)) {
      lines.push({ kind: "removed", text: `Removed ${node.label}`, nodeIds: [node.id] });
    }
  }

  const beforeEdges = new Map(input.before.edges.map((edge) => [edge.id, edge]));
  const afterEdges = new Map(input.after.edges.map((edge) => [edge.id, edge]));
  for (const edge of input.after.edges) {
    const previous = beforeEdges.get(edge.id);
    const endpoints = [edge.source, edge.target];
    if (!previous) {
      lines.push({
        kind: "connected",
        text: `Connected ${labelOf(input.after, edge.source)} to ${labelOf(input.after, edge.target)}`,
        nodeIds: endpoints,
      });
      for (const id of endpoints) {
        if (!newNodeIds.includes(id) && !changedNodeIds.includes(id)) changedNodeIds.push(id);
      }
      continue;
    }
    if (edgeSignature(previous) !== edgeSignature(edge)) {
      lines.push({
        kind: "updated",
        text: `Updated the connection from ${labelOf(input.after, edge.source)} to ${labelOf(input.after, edge.target)}`,
        nodeIds: endpoints,
      });
      for (const id of endpoints) {
        if (!newNodeIds.includes(id) && !changedNodeIds.includes(id)) changedNodeIds.push(id);
      }
    }
  }

  for (const edge of input.before.edges) {
    if (!afterEdges.has(edge.id)) {
      lines.push({
        kind: "disconnected",
        text: `Disconnected ${labelOf(input.before, edge.source)} from ${labelOf(input.before, edge.target)}`,
        nodeIds: [edge.source, edge.target],
      });
    }
  }

  if (lines.length === 0) return null;

  const summary = input.kind === "undo" ? "Undo" : input.kind === "redo" ? "Redo" : "What changed";
  return {
    id: `${input.kind}-${input.after.revision}-${input.before.revision}-${lines.length}`,
    revision: input.after.revision,
    source: input.source,
    kind: input.kind,
    summary,
    lines,
    grouped: lines.length > 1,
    newNodeIds,
    changedNodeIds,
  };
}

export function suggestedPrompts(input: {
  mode: InterviewMode;
  interviewLocked: boolean;
  scenario: Scenario | null;
  selectedLabel: string | null;
}): string[] {
  const inspect = input.selectedLabel ? `Inspect ${input.selectedLabel}` : "Inspect the architecture";
  const testName = input.scenario?.publicTests[0]?.name;
  const run = testName ? `Run the ${testName} test` : "Run a public test";
  const prompts = ["What does the prompt require?", inspect, run];
  if (!input.interviewLocked && (input.mode === "tutor" || input.mode === "guided")) {
    prompts.push("I'm stuck, recommend what to add");
  }
  return prompts;
}
