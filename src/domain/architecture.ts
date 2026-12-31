import { catalogEntry, defaultConfig } from "./catalog";
import { createId } from "./ids";
import type { Architecture, ArchitectureNode, ComponentType, Position } from "./types";

export function emptyArchitecture(): Architecture {
  return {
    id: createId("arch"),
    revision: 0,
    nodes: [],
    edges: [],
    groups: [],
  };
}

export function createNode(type: ComponentType, position: Position, label?: string): ArchitectureNode {
  const entry = catalogEntry(type);
  return {
    id: createId("node"),
    type,
    label: label ?? entry.label,
    position,
    config: defaultConfig(type),
    groupId: null,
    trustZone: "internal",
    tenantScope: "shared",
    dataOwner: "platform",
  };
}

export function cloneArchitecture(architecture: Architecture): Architecture {
  return structuredClone(architecture);
}

export function findNode(architecture: Architecture, nodeId: string): ArchitectureNode | undefined {
  return architecture.nodes.find((node) => node.id === nodeId);
}

export function nodesOfType(architecture: Architecture, type: ComponentType): ArchitectureNode[] {
  return architecture.nodes.filter((node) => node.type === type);
}

export function hasType(architecture: Architecture, type: ComponentType): boolean {
  return architecture.nodes.some((node) => node.type === type);
}

export function outgoing(architecture: Architecture, nodeId: string) {
  return architecture.edges.filter((edge) => edge.source === nodeId);
}

export function incoming(architecture: Architecture, nodeId: string) {
  return architecture.edges.filter((edge) => edge.target === nodeId);
}
