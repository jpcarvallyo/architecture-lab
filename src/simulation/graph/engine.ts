import { createId } from "../../domain/ids";
import type { Architecture } from "../../domain/types";
import {
  SIMULATION_DISCLAIMER,
  type Health,
  type NodeSample,
  type SimulationInput,
  type SimulationResult,
} from "../types";
import { isWorkflowFault, simulateCampaignWorkflow, type WorkflowProtections } from "../workflow";
import { compileArchitecture, nodeCovers, reachableNodeIds } from "./compile";
import { CONSERVATION_EPSILON } from "./types";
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

function outstandingAmount(origin: { amount: number; completedAmount: number; failedAmount: number }): number {
  return Math.max(0, origin.amount - origin.completedAmount - origin.failedAmount);
}

function weightedPercentile(samples: Array<{ latencyMs: number; amount: number }>, percentileRank: number): number {
  const sorted = samples.filter((sample) => sample.amount > CONSERVATION_EPSILON).sort((a, b) => a.latencyMs - b.latencyMs);
  const total = sorted.reduce((sum, sample) => sum + sample.amount, 0);
  if (total <= 0) return 0;
  const target = total * (percentileRank / 100);
  let seen = 0;
  for (const sample of sorted) {
    seen += sample.amount;
    if (seen + CONSERVATION_EPSILON >= target) return sample.latencyMs;
  }
  return sorted[sorted.length - 1]?.latencyMs ?? 0;
}

function agenticMeasurements(architecture: Architecture, input: SimulationInput) {
  const compiled = compileArchitecture(architecture);
  const graph = compiled.graph;
  const live = graph ? reachableNodeIds(graph) : new Set<string>();
  const nodes = graph ? graph.nodes.filter((node) => live.has(node.id)) : [];
  const ofType = (type: (typeof nodes)[number]["type"]) => nodes.filter((node) => node.type === type);
  const llm = ofType("llm-provider")[0];
  const registry = ofType("tool-registry")[0];
  const semantic = ofType("semantic-retrieval")[0];
  const context = ofType("context-manager")[0];
  const budget = ofType("token-budget")[0];
  const harness = ofType("agent-harness")[0];
  const exposedTools = semantic?.config.semanticDiscovery
    ? Math.min(semantic.config.exposedTools, registry?.config.exposedTools ?? semantic.config.exposedTools)
    : (registry?.config.exposedTools ?? 0);
  const toolTokens = exposedTools * (registry?.config.toolSchemaTokens ?? 180);
  const rawWindow = context?.config.contextCapacity || llm?.config.contextCapacity || 128000;
  const window = input.fault.kind === "context-overflow" && !context ? Math.round(rawWindow * 0.2) : rawWindow;
  const usedContext = 6000 + input.workload.tokensPerRun + toolTokens + (input.fault.kind === "context-overflow" ? 20000 : 0);
  const overflow = usedContext > window;
  const budgetLimits = [budget?.config.tokenBudget ?? 0, harness?.config.tokenBudget ?? 0].filter((limit) => limit > 0);
  const budgetLimit = budgetLimits.length > 0 ? Math.min(...budgetLimits) : 0;
  return {
    overflow,
    budgetLimit,
    usedContext,
    window,
  };
}

function estimatedCost(architecture: Architecture, processedByNode: Map<string, number>, tokenConsumption: number, agentic: boolean): number {
  const compiled = compileArchitecture(architecture);
  const graph = compiled.graph;
  const live = graph ? reachableNodeIds(graph) : new Set<string>();
  let cost = 0;
  for (const node of graph?.nodes ?? []) {
    if (!live.has(node.id)) continue;
    cost += (processedByNode.get(node.id) ?? 0) * node.config.costPerOperation;
  }
  if (agentic) cost += (tokenConsumption / 1000) * 0.002;
  return cost;
}

function lightTenantCompletion(
  architecture: Architecture,
  input: SimulationInput,
  completedAmount: number,
  failedAmount: number,
  pendingAmount: number,
): number {
  const total = completedAmount + failedAmount + pendingAmount;
  if (total <= CONSERVATION_EPSILON) return completedAmount > 0 ? 1 : 0;
  const lightShare = input.workload.tenants > 1 ? Math.max(0, 1 - input.workload.heavyTenantShare) : 1;
  if (lightShare <= CONSERVATION_EPSILON) return Math.min(1, completedAmount / total);
  const compiled = compileArchitecture(architecture);
  const graph = compiled.graph;
  const live = graph ? reachableNodeIds(graph) : new Set<string>();
  const fair = Boolean(
    graph?.nodes.some(
      (node) =>
        live.has(node.id) && (node.config.fairScheduling || node.config.scheduling === "fair" || node.config.perTenantLimit > 0),
    ),
  );
  const contended = input.fault.kind === "tenant-starvation" || input.workload.heavyTenantShare >= 0.7;
  const lightOffered = total * lightShare;
  const lightCompleted = fair || !contended ? completedAmount * lightShare : Math.max(0, completedAmount - total * (1 - lightShare));
  return Math.min(1, lightCompleted / lightOffered);
}

function compiledProtections(architecture: Architecture): WorkflowProtections | null {
  const compiled = compileArchitecture(architecture);
  if (!compiled.graph) return null;
  const graph = compiled.graph;
  const live = reachableNodeIds(graph);
  const tools = graph.nodes.filter((node) => node.type === "tool-execution" && live.has(node.id));
  const operation = tools[0];
  const coversTool = (toolId: string, type: typeof graph.nodes[number]["type"]) =>
    graph.nodes.some((node) => node.type === type && live.has(node.id) && nodeCovers(graph, node.id, toolId));
  const covers = (type: typeof graph.nodes[number]["type"]) => tools.length > 0 && tools.every((tool) => coversTool(tool.id, type));
  const rbacFor = (toolId: string) =>
    graph.nodes.find((node) => node.type === "rbac-service" && live.has(node.id) && nodeCovers(graph, node.id, toolId));
  const rbacNodes = tools.map((tool) => rbacFor(tool.id));
  const rbac = rbacNodes.length > 0 && rbacNodes.every((node) => node?.config.permissionFilter) ? rbacNodes[0] : undefined;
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
    rbac: Boolean(rbac?.config.permissionFilter) && tools.length > 0 && rbacNodes.every((node) => Boolean(node?.config.permissionFilter)),
    tenantScoped: tools.length > 0 && rbacNodes.every((node) => Boolean(node && node.tenantScope !== "shared")),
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
  const dep = (type: typeof graph.nodes[number]["type"]) => {
    const matches = graph.nodes
      .filter(
        (node) =>
          node.type === type &&
          live.has(node.id) &&
          (graph.edges.some((edge) => edge.source === app.id && edge.target === node.id) || nodeCovers(graph, node.id, app.id)),
      )
      .sort((a, b) => a.id.localeCompare(b.id));
    return matches.length === 1 ? matches[0] : undefined;
  };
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
  const parentIds = new Set(parents.map((origin) => origin.causationId));
  const completedAmount = parents.reduce((sum, origin) => sum + origin.completedAmount, 0);
  const failedAmount = parents.reduce((sum, origin) => sum + origin.failedAmount, 0);
  const pendingAmount = parents.reduce((sum, origin) => sum + outstandingAmount(origin), 0);
  const latencySamples = runtime.cohortLatencies.filter((sample) => parentIds.has(sample.causationId));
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

  let p95 = weightedPercentile(latencySamples, 95);
  let p50 = weightedPercentile(latencySamples, 50);
  let p99 = weightedPercentile(latencySamples, 99);
  if (frontend) {
    p50 = frontend.renderMs;
    p95 = frontend.renderMs * 1.4;
    p99 = frontend.renderMs * 1.8;
  }

  const agentic = input.track === "agentic" ? agenticMeasurements(input.architecture, input) : null;
  if (agentic?.overflow) notes.push(`Context assembly needs about ${Math.round(agentic.usedContext)} tokens against a ${agentic.window} token window.`);
  if (agentic && agentic.budgetLimit > 0 && runtime.tokenConsumption >= agentic.budgetLimit * Math.max(1, input.workload.durationSec / 10) && failedAmount > 0) {
    notes.push("Token budget was exhausted, so additional agent runs were refused.");
  }
  const processedByNode = new Map(compiled.graph.nodes.map((node) => [node.id, runtime.nodeStats.get(node.id)?.processed ?? 0]));
  const tokenConsumption = agentic ? runtime.tokenConsumption : completedAmount * input.workload.tokensPerRun;
  const cost = estimatedCost(input.architecture, processedByNode, tokenConsumption, input.track === "agentic");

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
    contextOverflows: agentic ? Number(runtime.contextOverflows.toFixed(3)) : 0,
    tokenConsumption: Number(tokenConsumption.toFixed(0)),
    estimatedCostUsd: Number(cost.toFixed(4)),
    staleReadRate: runtime.reads > 0 ? Number((runtime.staleReads / runtime.reads).toFixed(4)) : 0,
    droppedFrames: frontend?.droppedFrames ?? 0,
    mainThreadUtilization: Number((frontend?.mainThreadUtilization ?? 0).toFixed(3)),
    queueDepthPeak: Number(runtime.queueDepthPeak.toFixed(1)),
    databaseDemand: Number((runtime.databaseDemand / runtime.durationSec).toFixed(2)),
    lightTenantCompletion: Number(lightTenantCompletion(input.architecture, input, completedAmount, failedAmount, pendingAmount).toFixed(4)),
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
