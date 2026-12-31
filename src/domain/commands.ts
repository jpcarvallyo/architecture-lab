import { z } from "zod";
import { cloneArchitecture, createNode, findNode } from "./architecture";
import { catalogEntry, isComponentType } from "./catalog";
import { connectionError } from "./connections";
import { cleanArchitectureLayout } from "./layout";
import { createId } from "./ids";
import type {
  Architecture,
  ArchitectureCommand,
  CommandResult,
  ComponentConfig,
  ComponentType,
} from "./types";
import { COMPONENT_TYPES } from "./types";

const configPatchSchema = z
  .object({
    replicas: z.number().int().min(0).max(500).optional(),
    capacityPerReplica: z.number().min(0).max(1_000_000).optional(),
    maxConcurrency: z.number().min(0).max(1_000_000).optional(),
    processingMs: z.number().min(0).max(120_000).optional(),
    memoryMb: z.number().min(0).max(1_000_000).optional(),
    cacheHitRate: z.number().min(0).max(1).optional(),
    cacheTtlSec: z.number().min(0).max(86_400).optional(),
    queueDepthLimit: z.number().min(0).max(10_000_000).optional(),
    retryPolicy: z.enum(["none", "bounded", "exponential"]).optional(),
    maxRetries: z.number().int().min(0).max(20).optional(),
    availabilityZone: z.string().min(1).max(32).optional(),
    tokenThroughput: z.number().min(0).optional(),
    contextCapacity: z.number().min(0).optional(),
    costPerOperation: z.number().min(0).optional(),
    failureProbability: z.number().min(0).max(1).optional(),
    maxRenderHz: z.number().min(1).max(240).optional(),
    readCapacity: z.number().min(0).optional(),
    writeCapacity: z.number().min(0).optional(),
    connectionPool: z.number().min(0).optional(),
    replicationLagMs: z.number().min(0).optional(),
    shards: z.number().int().min(1).max(256).optional(),
    hotKeyShare: z.number().min(0).max(1).optional(),
    requestCoalescing: z.boolean().optional(),
    stampedeProtection: z.boolean().optional(),
    visibilityTimeoutSec: z.number().min(0).optional(),
    scheduling: z.enum(["fifo", "priority", "fair"]).optional(),
    perTenantLimit: z.number().min(0).optional(),
    admissionControl: z.boolean().optional(),
    requestsPerMinute: z.number().min(0).optional(),
    tokensPerMinute: z.number().min(0).optional(),
    exposedTools: z.number().int().min(0).max(10_000).optional(),
    toolSchemaTokens: z.number().min(0).optional(),
    retrievalRelevance: z.number().min(0).max(1).optional(),
    semanticDiscovery: z.boolean().optional(),
    permissionFilter: z.boolean().optional(),
    bindsApprovalToArgs: z.boolean().optional(),
    approvalTtlSec: z.number().min(0).optional(),
    idempotencyEnabled: z.boolean().optional(),
    checkpointEnabled: z.boolean().optional(),
    fairScheduling: z.boolean().optional(),
    tokenBudget: z.number().min(0).optional(),
    falsePositiveRate: z.number().min(0).max(1).optional(),
    falseNegativeRate: z.number().min(0).max(1).optional(),
    subscriptionMode: z.enum(["global", "selector", "colocated"]).optional(),
    virtualized: z.boolean().optional(),
    batchEvents: z.boolean().optional(),
    offloadToWorker: z.boolean().optional(),
    mountedComponents: z.number().min(0).optional(),
    subscribersPerEvent: z.number().min(0).optional(),
    failoverSec: z.number().min(0).optional(),
    circuitOpen: z.boolean().optional(),
  })
  .strict();

export const commandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("add_component"),
    componentType: z.enum(COMPONENT_TYPES),
    label: z.string().min(1).max(80).optional(),
    position: z.object({ x: z.number(), y: z.number() }).optional(),
  }),
  z.object({
    type: z.literal("update_component"),
    nodeId: z.string().min(1),
    label: z.string().min(1).max(80).optional(),
    config: configPatchSchema.optional(),
    trustZone: z.string().min(1).max(40).optional(),
    tenantScope: z.string().min(1).max(40).optional(),
    dataOwner: z.string().min(1).max(40).optional(),
  }),
  z.object({ type: z.literal("remove_component"), nodeId: z.string().min(1) }),
  z.object({
    type: z.literal("connect_components"),
    sourceId: z.string().min(1),
    targetId: z.string().min(1),
    kind: z.enum(["sync", "async"]).optional(),
    label: z.string().max(80).optional(),
    boundary: z.enum(["none", "trust", "tenant", "zone", "ownership"]).optional(),
  }),
  z.object({ type: z.literal("disconnect_components"), edgeId: z.string().min(1) }),
  z.object({
    type: z.literal("move_component"),
    nodeId: z.string().min(1),
    position: z.object({ x: z.number(), y: z.number() }),
  }),
  z.object({ type: z.literal("clone_component"), nodeId: z.string().min(1) }),
  z.object({ type: z.literal("layout_diagram") }),
  z.object({
    type: z.literal("group_components"),
    nodeIds: z.array(z.string().min(1)).min(2),
    label: z.string().min(1).max(80),
  }),
  z.object({
    type: z.literal("label_edge"),
    edgeId: z.string().min(1),
    label: z.string().max(80),
    kind: z.enum(["sync", "async"]).optional(),
    boundary: z.enum(["none", "trust", "tenant", "zone", "ownership"]).optional(),
  }),
  z.object({ type: z.literal("replace_architecture"), architecture: z.custom<Architecture>() }),
]);

function fail(architecture: Architecture, error: string): CommandResult {
  return { ok: false, architecture, error };
}

function bump(architecture: Architecture): Architecture {
  return { ...architecture, revision: architecture.revision + 1 };
}

function fieldAllowed(type: ComponentType, key: keyof ComponentConfig): boolean {
  return catalogEntry(type).fields.includes(key) || key === "availabilityZone";
}

export function applyCommand(current: Architecture, raw: ArchitectureCommand): CommandResult {
  const parsed = commandSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(current, parsed.error.issues[0]?.message ?? "Invalid command");
  }
  const command = parsed.data as ArchitectureCommand;
  const architecture = cloneArchitecture(current);

  switch (command.type) {
    case "add_component": {
      if (!isComponentType(command.componentType)) return fail(current, "Unknown component type");
      const index = architecture.nodes.length;
      const position = command.position ?? { x: 48 + index * 210, y: 72 };
      const node = createNode(command.componentType, position, command.label);
      architecture.nodes.push(node);
      return { ok: true, architecture: bump(architecture), createdId: node.id };
    }
    case "update_component": {
      const node = findNode(architecture, command.nodeId);
      if (!node) return fail(current, "Component not found");
      if (command.label) node.label = command.label;
      if (command.trustZone) node.trustZone = command.trustZone;
      if (command.tenantScope) node.tenantScope = command.tenantScope;
      if (command.dataOwner) node.dataOwner = command.dataOwner;
      if (command.config) {
        for (const key of Object.keys(command.config) as Array<keyof ComponentConfig>) {
          if (!fieldAllowed(node.type, key)) {
            return fail(current, `${key} is not a property of ${node.label}`);
          }
        }
        node.config = { ...node.config, ...command.config };
      }
      return { ok: true, architecture: bump(architecture) };
    }
    case "remove_component": {
      if (!findNode(architecture, command.nodeId)) return fail(current, "Component not found");
      architecture.nodes = architecture.nodes.filter((node) => node.id !== command.nodeId);
      architecture.edges = architecture.edges.filter(
        (edge) => edge.source !== command.nodeId && edge.target !== command.nodeId,
      );
      architecture.groups = architecture.groups
        .map((group) => ({ ...group, nodeIds: group.nodeIds.filter((id) => id !== command.nodeId) }))
        .filter((group) => group.nodeIds.length > 0);
      return { ok: true, architecture: bump(architecture) };
    }
    case "connect_components": {
      const source = findNode(architecture, command.sourceId);
      const target = findNode(architecture, command.targetId);
      if (!source || !target) {
        return fail(current, "Both components must exist");
      }
      if (command.sourceId === command.targetId) return fail(current, "A component cannot connect to itself");
      const blocked = connectionError(source, target);
      if (blocked) return fail(current, blocked);
      const duplicate = architecture.edges.some(
        (edge) => edge.source === command.sourceId && edge.target === command.targetId,
      );
      if (duplicate) return fail(current, "Those components are already connected");
      const edgeId = createId("edge");
      architecture.edges.push({
        id: edgeId,
        source: command.sourceId,
        target: command.targetId,
        kind: command.kind ?? "sync",
        label: command.label ?? "",
        boundary: command.boundary ?? "none",
      });
      return { ok: true, architecture: bump(architecture), createdId: edgeId };
    }
    case "disconnect_components": {
      if (!architecture.edges.some((edge) => edge.id === command.edgeId)) return fail(current, "Connection not found");
      architecture.edges = architecture.edges.filter((edge) => edge.id !== command.edgeId);
      return { ok: true, architecture: bump(architecture) };
    }
    case "move_component": {
      const node = findNode(architecture, command.nodeId);
      if (!node) return fail(current, "Component not found");
      node.position = command.position;
      return { ok: true, architecture: bump(architecture) };
    }
    case "layout_diagram": {
      return { ok: true, architecture: cleanArchitectureLayout(current) };
    }
    case "clone_component": {
      const node = findNode(architecture, command.nodeId);
      if (!node) return fail(current, "Component not found");
      const copy = createNode(node.type, { x: node.position.x + 36, y: node.position.y + 36 }, `${node.label} copy`);
      copy.config = { ...node.config };
      copy.trustZone = node.trustZone;
      copy.tenantScope = node.tenantScope;
      copy.dataOwner = node.dataOwner;
      architecture.nodes.push(copy);
      return { ok: true, architecture: bump(architecture), createdId: copy.id };
    }
    case "group_components": {
      const missing = command.nodeIds.some((id) => !findNode(architecture, id));
      if (missing) return fail(current, "Every grouped component must exist");
      const groupId = createId("group");
      architecture.groups.push({ id: groupId, label: command.label, nodeIds: [...command.nodeIds] });
      for (const node of architecture.nodes) {
        if (command.nodeIds.includes(node.id)) node.groupId = groupId;
      }
      return { ok: true, architecture: bump(architecture), createdId: groupId };
    }
    case "label_edge": {
      const edge = architecture.edges.find((item) => item.id === command.edgeId);
      if (!edge) return fail(current, "Connection not found");
      edge.label = command.label;
      if (command.kind) edge.kind = command.kind;
      if (command.boundary) edge.boundary = command.boundary;
      return { ok: true, architecture: bump(architecture) };
    }
    case "replace_architecture": {
      const next = cloneArchitecture(command.architecture);
      next.revision = current.revision + 1;
      return { ok: true, architecture: next };
    }
    default:
      return fail(current, "Unsupported command");
  }
}
