import { COMPONENT_TYPES, type Architecture, type ComponentType } from "../../domain/types";
import type {
  AgentStage,
  CompileResult,
  CompiledEdge,
  CompiledGraph,
  CompiledNode,
  RouteMode,
  SimulationDiagnostic,
} from "./types";

const KNOWN_TYPES = new Set<string>(COMPONENT_TYPES);

const AGENT_TYPES = new Set<ComponentType>([
  "agent-harness",
  "agent-orchestrator",
  "specialized-agent",
  "workflow-engine",
]);

const CACHE_TYPES = new Set<ComponentType>(["redis-cache", "cdn"]);
const DATASTORE_TYPES = new Set<ComponentType>([
  "postgres",
  "sharded-db",
  "object-storage",
  "search-index",
  "vector-db",
  "memory-store",
  "artifact-registry",
  "checkpoint-store",
  "idempotency-store",
]);
const PRIMARY_TYPES = new Set<ComponentType>(["postgres", "sharded-db"]);
const QUEUE_TYPES = new Set<ComponentType>(["message-queue", "event-stream"]);
const CACHE_ASIDE_HOSTS = new Set<ComponentType>(["app-server", "api-gateway", "worker"]);
const RENDER_DEPENDENCIES = new Set<ComponentType>([
  "selector-store",
  "virtualized-list",
  "event-buffer",
  "render-scheduler",
  "web-worker",
  "global-store",
  "component-subtree",
]);

const SINK_TYPES = new Set<ComponentType>([
  "postgres",
  "sharded-db",
  "object-storage",
  "search-index",
  "vector-db",
  "memory-store",
  "artifact-registry",
  "checkpoint-store",
  "idempotency-store",
  "redis-cache",
  "cdn",
  "read-replica",
  "db-standby",
  "dead-letter-queue",
  "llm-provider",
  "tool-execution",
  "react-app",
  "deterministic-validator",
  "evaluation-engine",
  "llm-judge",
  "guardrail",
  "token-budget",
  "trace-collector",
  "prompt-injection-detector",
  "approval-gate",
  "rbac-service",
  "embedding-model",
  "selector-store",
  "virtualized-list",
  "event-buffer",
  "render-scheduler",
  "web-worker",
  "global-store",
  "component-subtree",
  "indexeddb",
  "service-worker",
  "server-state-cache",
  "collaborative-editor",
  "offline-sync",
  "optimistic-updates",
]);

const STAGE_BY_TYPE: Partial<Record<ComponentType, AgentStage>> = {
  "rag-retriever": "retrieval",
  "semantic-retrieval": "retrieval",
  "tool-registry": "retrieval",
  "embedding-model": "retrieval",
  "context-manager": "context",
  "memory-store": "context",
  "llm-provider": "model",
  "model-router": "model",
  "deterministic-validator": "validation",
  "evaluation-engine": "validation",
  "llm-judge": "validation",
  guardrail: "validation",
  "prompt-injection-detector": "validation",
  "message-queue": "queue",
  "event-stream": "queue",
  pubsub: "queue",
  "approval-gate": "approval",
  "rbac-service": "authorization",
  "token-budget": "authorization",
  "tool-execution": "execution",
  "mcp-server": "execution",
  "idempotency-store": "idempotency",
  "checkpoint-store": "checkpoint",
};

const PROTECTION_ROLES: ComponentType[] = [
  "message-queue",
  "event-stream",
  "approval-gate",
  "rbac-service",
  "idempotency-store",
  "checkpoint-store",
  "selector-store",
  "virtualized-list",
  "render-scheduler",
  "event-buffer",
  "global-store",
  "web-worker",
];

function diagnostic(
  code: SimulationDiagnostic["code"],
  message: string,
  nodeId: string | null = null,
  edgeId: string | null = null,
): SimulationDiagnostic {
  return { code, message, nodeId, edgeId };
}

function outgoing(edges: CompiledEdge[], nodeId: string): CompiledEdge[] {
  return edges.filter((edge) => edge.source === nodeId);
}

function reachableFrom(edges: CompiledEdge[], starts: string[]): Set<string> {
  const seen = new Set<string>(starts);
  const queue = [...starts];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) break;
    for (const edge of edges) {
      if (edge.source === id && !seen.has(edge.target)) {
        seen.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  return seen;
}

function dominates(edges: CompiledEdge[], ingressIds: string[], candidate: string, operation: string): boolean {
  if (candidate === operation) return false;
  const blocked = edges.filter((edge) => edge.source !== candidate && edge.target !== candidate);
  const withoutCandidate = reachableFrom(
    blocked,
    ingressIds.filter((id) => id !== candidate),
  );
  if (ingressIds.includes(candidate)) return false;
  return !withoutCandidate.has(operation) && reachableFrom(edges, ingressIds).has(operation);
}

function assignMode(
  node: { id: string; type: ComponentType },
  successorIds: string[],
  nodesById: Map<string, { id: string; type: ComponentType }>,
  edges: CompiledEdge[],
  diagnostics: SimulationDiagnostic[],
): RouteMode {
  const successors = successorIds.map((id) => nodesById.get(id)).filter((item) => item !== undefined);
  if (node.type === "client" || node.type === "browser-client") {
    if (successorIds.length === 0) {
      diagnostics.push(diagnostic("NO_SUCCESSOR", `${node.type} has no successor.`, node.id));
    }
    return "ingress";
  }
  if (successorIds.length === 0) {
    if (SINK_TYPES.has(node.type)) return node.type === "read-replica" ? "sink" : "sink";
    diagnostics.push(diagnostic("NO_SUCCESSOR", `${node.type} has no successor.`, node.id));
    return "reject";
  }
  if (node.type === "load-balancer") return "split";
  if (node.type === "pubsub") return "broadcast";
  if (QUEUE_TYPES.has(node.type)) return "compete";
  if (PRIMARY_TYPES.has(node.type)) return "primary";
  if (node.type === "model-router") {
    if (successors.some((successor) => successor.type !== "llm-provider")) {
      diagnostics.push(diagnostic("AMBIGUOUS_ROUTE", "A model router may only succeed to LLM providers.", node.id));
      return "reject";
    }
    return "split";
  }
  if (node.type === "react-app") {
    if (!successors.every((successor) => RENDER_DEPENDENCIES.has(successor.type))) {
      diagnostics.push(diagnostic("AMBIGUOUS_ROUTE", "A React app may only connect to render dependencies.", node.id));
      return "reject";
    }
    const dependencyTypes = successors.map((successor) => successor.type);
    if (new Set(dependencyTypes).size !== dependencyTypes.length) {
      diagnostics.push(diagnostic("AMBIGUOUS_ROUTE", "A React app has more than one dependency of the same render role.", node.id));
      return "reject";
    }
    return "dependency";
  }
  if (CACHE_ASIDE_HOSTS.has(node.type) && successorIds.length > 1) {
    const caches = successors.filter((successor) => CACHE_TYPES.has(successor.type));
    const stores = successors.filter((successor) => DATASTORE_TYPES.has(successor.type));
    if (caches.length === 1 && stores.length === 1 && successorIds.length === 2) {
      const cache = caches[0];
      const store = stores[0];
      if (cache && store && edges.some((edge) => edge.source === cache.id && edge.target === store.id)) return "cache";
      diagnostics.push(
        diagnostic("UNSUPPORTED_CACHE_ROUTE", "Cache-aside requires the cache to connect to the datastore successor.", node.id),
      );
      return "reject";
    }
    if (caches.length > 0) {
      diagnostics.push(diagnostic("UNSUPPORTED_CACHE_ROUTE", "A side cache without a miss path is not a supported route.", node.id));
      return "reject";
    }
    diagnostics.push(diagnostic("AMBIGUOUS_ROUTE", `${node.type} has an unsupported multi-successor route.`, node.id));
    return "reject";
  }
  if (AGENT_TYPES.has(node.type) && successorIds.length > 1) {
    const stages = successors.map((successor) => STAGE_BY_TYPE[successor.type]);
    if (stages.some((stage) => stage === undefined)) {
      diagnostics.push(diagnostic("AMBIGUOUS_ROUTE", "An agent successor is outside the staged route set.", node.id));
      return "reject";
    }
    if (new Set(stages).size !== stages.length) {
      diagnostics.push(diagnostic("AMBIGUOUS_ROUTE", "Two agent successors occupy the same stage.", node.id));
      return "reject";
    }
    return "staged";
  }
  if (successorIds.length === 1) {
    if (CACHE_TYPES.has(node.type)) return "cache";
    return "forward";
  }
  if (CACHE_TYPES.has(node.type) && successors.every((successor) => DATASTORE_TYPES.has(successor.type) || successor.type === "read-replica")) {
    return "cache";
  }
  diagnostics.push(diagnostic("AMBIGUOUS_ROUTE", `${node.type} has multiple successors and no routing mode.`, node.id));
  return "reject";
}

export function compileArchitecture(architecture: Architecture): CompileResult {
  const diagnostics: SimulationDiagnostic[] = [];
  const nodesById = new Map(architecture.nodes.map((node) => [node.id, node]));

  for (const node of architecture.nodes) {
    if (!KNOWN_TYPES.has(node.type)) {
      diagnostics.push(diagnostic("UNSUPPORTED_COMPONENT", `Unsupported component ${node.type}.`, node.id));
    }
  }

  const edges: CompiledEdge[] = [];
  for (const edge of architecture.edges) {
    if (!nodesById.has(edge.source) || !nodesById.has(edge.target)) {
      diagnostics.push(diagnostic("ORPHAN_EDGE", "An edge refers to a missing component.", null, edge.id));
      continue;
    }
    edges.push({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      kind: edge.kind,
      boundary: edge.boundary,
    });
  }

  const ingressIds = architecture.nodes
    .filter((node) => node.type === "client" || node.type === "browser-client")
    .map((node) => node.id)
    .sort((a, b) => a.localeCompare(b));
  if (ingressIds.length === 0) diagnostics.push(diagnostic("NO_INGRESS", "The graph has no ingress component."));

  const compiledNodes: CompiledNode[] = architecture.nodes.map((node) => {
    const successorIds = outgoing(edges, node.id)
      .map((edge) => edge.target)
      .sort((a, b) => a.localeCompare(b));
    const deadLetters = successorIds.filter((id) => nodesById.get(id)?.type === "dead-letter-queue");
    const routeIds = successorIds.filter((id) => nodesById.get(id)?.type !== "dead-letter-queue");
    if (deadLetters.length > 1) {
      diagnostics.push(diagnostic("AMBIGUOUS_ROUTE", `${node.type} connects to more than one dead-letter queue.`, node.id));
    }
    const mode = assignMode(node, routeIds, nodesById, edges, diagnostics);
    return {
      id: node.id,
      type: node.type,
      label: node.label,
      config: { ...node.config },
      trustZone: node.trustZone,
      tenantScope: node.tenantScope,
      dataOwner: node.dataOwner,
      mode,
      successorIds,
    };
  });

  const live = reachableFrom(edges, ingressIds);
  const hasBrowser = architecture.nodes.some((node) => node.type === "browser-client");
  const reactApps = architecture.nodes.filter((node) => node.type === "react-app" && live.has(node.id));
  if (hasBrowser && reactApps.length === 0) {
    diagnostics.push(diagnostic("NO_SUCCESSOR", "A frontend graph has ingress and no reachable React app."));
  }

  for (const edge of edges) {
    const target = nodesById.get(edge.target);
    const source = nodesById.get(edge.source);
    if (target?.type === "read-replica" && source && !PRIMARY_TYPES.has(source.type)) {
      diagnostics.push(diagnostic("WRITE_TO_REPLICA", "A write path reaches a read replica.", target.id, edge.id));
    }
  }

  const operations = compiledNodes.filter((node) => node.type === "tool-execution" || node.type === "react-app");
  for (const operation of operations) {
    if (!live.has(operation.id)) continue;
    for (const role of PROTECTION_ROLES) {
      const covering = compiledNodes.filter(
        (node) => node.type === role && live.has(node.id) && dominates(edges, ingressIds, node.id, operation.id),
      );
      if (covering.length > 1) {
        diagnostics.push(
          diagnostic("AMBIGUOUS_ROUTE", `More than one ${role} covers ${operation.type}.`, operation.id),
        );
      }
    }
  }

  const reachableRbac = compiledNodes.filter((node) => node.type === "rbac-service" && live.has(node.id));
  const scopes = new Set(reachableRbac.map((node) => node.tenantScope));
  if (reachableRbac.length > 1 && scopes.size > 1) {
    diagnostics.push(diagnostic("AMBIGUOUS_ROUTE", "Reachable RBAC services disagree on tenant scope."));
  }

  diagnostics.sort((a, b) => a.code.localeCompare(b.code) || (a.nodeId ?? "").localeCompare(b.nodeId ?? "") || a.message.localeCompare(b.message));

  if (diagnostics.length > 0) return { graph: null, diagnostics };

  const graph: CompiledGraph = {
    nodes: compiledNodes,
    edges,
    ingressIds,
    nodeCount: compiledNodes.length,
  };
  return { graph, diagnostics: [] };
}

export function nodeCovers(graph: CompiledGraph, candidateId: string, operationId: string): boolean {
  return dominates(graph.edges, graph.ingressIds, candidateId, operationId);
}

export function reachableNodeIds(graph: CompiledGraph): Set<string> {
  return reachableFrom(graph.edges, graph.ingressIds);
}

