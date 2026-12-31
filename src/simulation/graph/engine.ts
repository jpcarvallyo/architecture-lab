import { createId } from "../../domain/ids";
import type { Architecture } from "../../domain/types";
import { percentile } from "../rng";
import {
  SIMULATION_DISCLAIMER,
  type Health,
  type NodeSample,
  type SimulationInput,
  type SimulationResult,
} from "../types";
import { isWorkflowFault, simulateCampaignWorkflow, type WorkflowProtections } from "../workflow";
import { compileArchitecture, nodeCovers, reachableNodeIds } from "./compile";
import { graphSimulationIdentity, type IdentityInput } from "./identity";
import { runCompiledGraph } from "./runtime";
import { ENGINE_VERSION, ROUTING_SCHEMA_VERSION, type GraphSimulationOutcome } from "./types";

export { compileArchitecture } from "./compile";
export { graphSimulationIdentity, resultCanGradeEngine, LEGACY_ENGINE_VERSION } from "./identity";
export { ENGINE_VERSION, ROUTING_SCHEMA_VERSION } from "./types";
export type { GraphSimulationOutcome } from "./types";

function healthFor(utilization: number, down: boolean): Health {
  if (down) return "unavailable";
  if (utilization > 0.95) return "saturated";
  if (utilization > 0.75) return "warn";
  return "healthy";
}

function compiledProtections(architecture: Architecture): WorkflowProtections | null {
  const compiled = compileArchitecture(architecture);
  if (!compiled.graph) return null;
  const graph = compiled.graph;
  const live = reachableNodeIds(graph);
  const tools = graph.nodes.filter((node) => node.type === "tool-execution" && live.has(node.id));
  const operation = tools[0];
  const covers = (type: typeof graph.nodes[number]["type"]) =>
    Boolean(operation && graph.nodes.some((node) => node.type === type && live.has(node.id) && nodeCovers(graph, node.id, operation.id)));
  const rbac = graph.nodes.find((node) => node.type === "rbac-service" && operation && nodeCovers(graph, node.id, operation.id));
  const approval = graph.nodes.find((node) => node.type === "approval-gate" && operation && nodeCovers(graph, node.id, operation.id));
  const queue = graph.nodes.find(
    (node) => (node.type === "message-queue" || node.type === "event-stream") && operation && nodeCovers(graph, node.id, operation.id),
  );
  const workflow = graph.nodes.find((node) => node.type === "workflow-engine" && live.has(node.id));
  const checkpoint = graph.nodes.some(
    (node) => node.type === "checkpoint-store" && workflow && graph.edges.some((edge) => edge.source === workflow.id && edge.target === node.id),
  );
  const idempotency =
    covers("idempotency-store") ||
    Boolean(operation && graph.edges.some((edge) => edge.source === operation.id && graph.nodes.find((node) => node.id === edge.target)?.type === "idempotency-store")) ||
    Boolean(operation?.config.idempotencyEnabled);
  return {
    checkpoints: checkpoint,
    lease: Boolean(queue && queue.config.visibilityTimeoutSec > 0),
    boundedRetry: (queue?.config.maxRetries ?? 0) > 0 || (workflow?.config.maxRetries ?? 0) > 0 || (operation?.config.maxRetries ?? 0) > 0,
    idempotency,
    approval: Boolean(approval),
    bindsApproval: Boolean(approval?.config.bindsApprovalToArgs),
    approvalTtlSec: approval?.config.approvalTtlSec ?? 0,
    rbac: Boolean(rbac?.config.permissionFilter),
    tenantScoped: Boolean(rbac && rbac.tenantScope !== "shared"),
    executionTimeAuth: Boolean(rbac?.config.permissionFilter),
    reconciliation: checkpoint && idempotency,
  };
}

function frontendMetrics(architecture: Architecture, input: SimulationInput) {
  const compiled = compileArchitecture(architecture);
  const graph = compiled.graph;
  if (!graph) return null;
  const live = reachableNodeIds(graph);
  const app = graph.nodes.find((node) => node.type === "react-app" && live.has(node.id));
  if (!app) return null;
  const dep = (type: typeof graph.nodes[number]["type"]) =>
    graph.nodes.find(
      (node) =>
        node.type === type &&
        live.has(node.id) &&
        (graph.edges.some((edge) => edge.source === app.id && edge.target === node.id) || nodeCovers(graph, node.id, app.id)),
    );
  const selectorStore = dep("selector-store");
  const globalStore = dep("global-store");
  const list = dep("virtualized-list");
  const buffer = dep("event-buffer");
  const scheduler = dep("render-scheduler");
  const worker = dep("web-worker");
  const events = input.fault.kind === "event-flood" ? Math.max(input.workload.eventsPerSec, 5000) : input.workload.eventsPerSec;
  const subscribers = selectorStore
    ? selectorStore.config.subscribersPerEvent
    : globalStore
      ? globalStore.config.subscribersPerEvent
      : 400;
  const mounted = list?.config.virtualized ? list.config.mountedComponents : app.config.mountedComponents;
  const batchHz = buffer?.config.batchEvents || scheduler?.config.batchEvents
    ? Math.min(buffer?.config.maxRenderHz ?? 60, scheduler?.config.maxRenderHz ?? 60, 15)
    : 60;
  const renderHz = Math.min(60, Math.max(1, buffer || scheduler ? batchHz : Math.min(60, events)));
  const workPerRender = subscribers * 0.012 + mounted * 0.02;
  const workerRelief = worker?.config.offloadToWorker ? 0.45 : 1;
  const mainThreadMsPerSec = renderHz * workPerRender * workerRelief * 8;
  const mainThreadUtilization = Math.min(1.8, mainThreadMsPerSec / 1000);
  const renderMs = workPerRender * workerRelief * 8;
  const droppedFrames = renderMs > 16.7 || mainThreadUtilization > 0.85
    ? Math.round(renderHz * Math.min(1, renderMs / 16.7 - 0.4) * input.workload.durationSec)
    : 0;
  return {
    events,
    subscribers,
    renderHz,
    mainThreadUtilization,
    droppedFrames: Math.max(0, droppedFrames),
    renderMs,
    selector: Boolean(selectorStore),
    virtualized: Boolean(list?.config.virtualized),
    batched: Boolean(buffer || scheduler),
  };
}

export function runGraphSimulation(input: SimulationInput): GraphSimulationOutcome {
  const compiled = compileArchitecture(input.architecture);
  const empty = {
    engineVersion: ENGINE_VERSION,
    routingSchemaVersion: ROUTING_SCHEMA_VERSION,
    diagnostics: compiled.diagnostics,
    result: null,
    conservation: {
      openingOutstanding: 0,
      ingress: 0,
      closingOutstanding: 0,
      successes: 0,
      failures: 0,
      maxAbsError: 0,
      childOpeningOutstanding: 0,
      childIngress: 0,
      childClosingOutstanding: 0,
      childSuccesses: 0,
      childFailures: 0,
      childMaxAbsError: 0,
    },
    grants: [],
    cohortLatencies: [],
    acceptedOriginal: 0,
    completedOriginal: 0,
    failedOriginal: 0,
    pendingOriginal: 0,
  } satisfies GraphSimulationOutcome;
  if (!compiled.graph) return empty;

  const runtime = runCompiledGraph(compiled.graph, input.workload, input.fault, input.seed, input.track);
  if (runtime.diagnostics.length > 0) {
    return { ...empty, diagnostics: runtime.diagnostics, conservation: runtime.conservation, grants: runtime.grants };
  }

  const parents = runtime.origins.filter((origin) => !origin.child);
  const completed = parents.filter((origin) => origin.completed);
  const failed = parents.filter((origin) => origin.failed);
  const pending = parents.filter((origin) => !origin.completed && !origin.failed);
  const completedAmount = completed.reduce((sum, origin) => sum + origin.amount, 0);
  const failedAmount = failed.reduce((sum, origin) => sum + origin.amount, 0);
  const pendingAmount = pending.reduce((sum, origin) => sum + origin.amount, 0);
  const latencySamples = completed
    .flatMap((origin) => Array.from({ length: Math.max(1, Math.round(origin.amount)) }, () => origin.latencyMs))
    .sort((a, b) => a - b);
  const frontend = input.track === "frontend" ? frontendMetrics(input.architecture, input) : null;
  const live = reachableNodeIds(compiled.graph);
  const reachableLlm = compiled.graph.nodes.some((node) => node.type === "llm-provider" && live.has(node.id));
  const notes = [...runtime.notes];
  if (input.track === "agentic" && !reachableLlm) notes.push("No reachable LLM provider is connected, so agent runs cannot complete.");

  const protections = compiledProtections(input.architecture);
  const rbacCovers = Boolean(protections?.rbac);
  let unauthorizedExecutions = 0;
  if (input.fault.kind === "unauthorized-tool") {
    const attempts = Math.max(1, Math.round(input.workload.agentRunsPerSec * input.workload.durationSec * 0.08));
    unauthorizedExecutions = rbacCovers && protections?.tenantScoped ? 0 : attempts;
  }

  const nodeSamples: NodeSample[] = compiled.graph.nodes.map((node) => {
    const stat = runtime.nodeStats.get(node.id);
    const processed = stat?.processed ?? 0;
    const offered = stat?.offered ?? 0;
    const utilization = offered > 0 ? Math.min(1.5, processed / Math.max(offered, 1e-6)) : 0;
    return {
      nodeId: node.id,
      label: node.label,
      type: node.type,
      utilization: Number(utilization.toFixed(3)),
      queueDepth: Number((stat?.queue ?? 0).toFixed(1)),
      throughput: Number((processed / runtime.durationSec).toFixed(2)),
      latencyMs: Number((stat?.latencyMs ?? node.config.processingMs).toFixed(1)),
      errorRate: offered > 0 ? Number(((stat?.errors ?? 0) / offered).toFixed(3)) : 0,
      health: healthFor(utilization, false),
      detail: live.has(node.id) ? "Reached by compiled ingress." : "Not reached by compiled ingress.",
    };
  });
  const bottleneck = [...nodeSamples].sort((a, b) => b.queueDepth - a.queueDepth || b.utilization - a.utilization)[0];

  let p95 = percentile(latencySamples, 95);
  let p50 = percentile(latencySamples, 50);
  let p99 = percentile(latencySamples, 99);
  if (frontend) {
    p50 = frontend.renderMs;
    p95 = frontend.renderMs * 1.4;
    p99 = frontend.renderMs * 1.8;
  }

  const result: SimulationResult = {
    id: createId("sim"),
    seed: input.seed,
    architectureRevision: input.architecture.revision,
    durationSec: runtime.durationSec,
    throughput: Number((completedAmount / runtime.durationSec).toFixed(2)),
    p50Ms: Number(p50.toFixed(1)),
    p95Ms: Number(p95.toFixed(1)),
    p99Ms: Number(p99.toFixed(1)),
    errorRate: Number((failedAmount + completedAmount + pendingAmount > 0 ? failedAmount / (failedAmount + completedAmount + pendingAmount) : 0).toFixed(4)),
    availability: Number(Math.max(0, 1 - (failedAmount + completedAmount + pendingAmount > 0 ? failedAmount / (failedAmount + completedAmount + pendingAmount) : 0)).toFixed(4)),
    recoverySec: 0,
    dataLoss: Number(runtime.dataLoss.toFixed(1)),
    duplicateSideEffects: 0,
    unauthorizedExecutions,
    contextOverflows: 0,
    tokenConsumption: Number((completedAmount * input.workload.tokensPerRun).toFixed(0)),
    estimatedCostUsd: 0,
    staleReadRate: runtime.reads > 0 ? Number((runtime.staleReads / runtime.reads).toFixed(4)) : 0,
    droppedFrames: frontend?.droppedFrames ?? 0,
    mainThreadUtilization: Number((frontend?.mainThreadUtilization ?? 0).toFixed(3)),
    queueDepthPeak: Number(runtime.queueDepthPeak.toFixed(1)),
    databaseDemand: Number((runtime.databaseDemand / runtime.durationSec).toFixed(2)),
    lightTenantCompletion: 1,
    redeliveredWork: runtime.redeliveredWork,
    renderUnits: frontend ? Number((frontend.subscribers * frontend.renderHz).toFixed(1)) : 0,
    workflowRecovered: 0,
    blindRetries: 0,
    alteredExecutions: 0,
    reauthorizationEnforced: 0,
    unknownOutcomesPreserved: 0,
    safeResolutions: 0,
    workflowFinalState: "",
    workflowTrace: [],
    timeline: runtime.timeline,
    nodes: nodeSamples,
    bottleneckNodeId: bottleneck?.nodeId ?? null,
    bottleneckLabel: bottleneck?.label ?? null,
    notes: [...new Set(notes)],
    disclaimer: SIMULATION_DISCLAIMER,
  };

  if (input.fault.kind === "primary-failure") {
    const standby = compiled.graph.nodes.find((node) => node.type === "db-standby" && live.has(node.id));
    result.recoverySec = standby ? Math.max(1, standby.config.failoverSec || 8) : runtime.durationSec;
  }

  if (isWorkflowFault(input.fault.kind) && protections) {
    const workflow = simulateCampaignWorkflow(input.architecture, input.fault.kind, input.seed, protections);
    result.duplicateSideEffects = workflow.duplicateSideEffects;
    result.unauthorizedExecutions = workflow.unauthorizedExecutions;
    result.workflowRecovered = workflow.recovered;
    result.blindRetries = workflow.blindRetries;
    result.alteredExecutions = workflow.alteredExecutions;
    result.reauthorizationEnforced = workflow.reauthorizationEnforced;
    result.unknownOutcomesPreserved = workflow.unknownOutcomesPreserved;
    result.safeResolutions = workflow.safeResolutions;
    result.workflowFinalState = workflow.finalState;
    result.workflowTrace = workflow.trace;
    result.notes = [...new Set([...result.notes, ...workflow.notes])];
  }

  return {
    engineVersion: ENGINE_VERSION,
    routingSchemaVersion: ROUTING_SCHEMA_VERSION,
    diagnostics: [],
    result,
    conservation: runtime.conservation,
    grants: runtime.grants,
    cohortLatencies: runtime.cohortLatencies,
    acceptedOriginal: parents.filter((origin) => origin.accepted).reduce((sum, origin) => sum + origin.amount, 0),
    completedOriginal: completedAmount,
    failedOriginal: failedAmount,
    pendingOriginal: pendingAmount,
  };
}

export function identityForRun(input: IdentityInput): string {
  return graphSimulationIdentity(input);
}
