import { hasType, nodesOfType } from "../domain/architecture";
import type { Architecture, ArchitectureNode } from "../domain/types";
import { createId } from "../domain/ids";
import { createRng, jitter, percentile } from "./rng";
import { isWorkflowFault, simulateCampaignWorkflow } from "./workflow";
import {
  SIMULATION_DISCLAIMER,
  type FaultInjection,
  type Health,
  type NodeSample,
  type SimulationInput,
  type SimulationResult,
  type TimePoint,
  type Workload,
} from "./types";

interface NodeRuntime {
  node: ArchitectureNode;
  queue: number;
  processed: number;
  rejected: number;
  errors: number;
  offered: number;
  utilization: number;
  latencyMs: number;
  downUntil: number;
  health: Health;
  detail: string;
}

const TICK_SEC = 0.5;

function nodeCapacity(node: ArchitectureNode, now: number, fault: FaultInjection, runtime: NodeRuntime): number {
  if (now < runtime.downUntil) return 0;
  if (fault.kind === "az-outage" && now >= fault.atSec && node.config.availabilityZone === (fault.zone ?? "az-a")) {
    const replicaInOtherZone = node.config.replicas > 1;
    if (!replicaInOtherZone) return 0;
  }
  if (node.type === "read-replica" || node.type === "db-standby") {
    if (node.type === "db-standby" && fault.kind !== "primary-failure") return 0;
  }
  const replicas = Math.max(0, node.config.replicas);
  if (node.type === "postgres" || node.type === "sharded-db" || node.type === "vector-db" || node.type === "memory-store") {
    const poolLimited = node.config.connectionPool > 0 ? Math.min(node.config.readCapacity + node.config.writeCapacity, node.config.connectionPool * 40) : node.config.readCapacity + node.config.writeCapacity;
    const shardPenalty = node.type === "sharded-db" ? Math.max(0.25, 1 - node.config.hotKeyShare * 0.6) : 1;
    const hot = fault.kind === "hot-partition" && now >= fault.atSec ? 0.35 : 1;
    return Math.max(1, poolLimited * replicas * shardPenalty * hot);
  }
  if (node.type === "read-replica") {
    return Math.max(0, node.config.readCapacity * replicas);
  }
  if (node.type === "llm-provider") {
    const rpmCap = node.config.requestsPerMinute / 60;
    const concurrencyCap = node.config.maxConcurrency / Math.max(0.05, node.config.processingMs / 1000);
    return Math.max(0.1, Math.min(rpmCap, concurrencyCap) * Math.max(1, replicas));
  }
  if (node.type === "redis-cache" || node.type === "cdn") {
    return Math.max(1, node.config.capacityPerReplica * Math.max(1, replicas));
  }
  const base = node.config.capacityPerReplica * Math.max(replicas, 1);
  const concurrencyCap = node.config.maxConcurrency > 0 ? node.config.maxConcurrency / Math.max(0.01, node.config.processingMs / 1000) : base;
  return Math.max(0.1, Math.min(base, concurrencyCap || base));
}

function isDown(runtime: NodeRuntime, now: number): boolean {
  return now < runtime.downUntil;
}

function reachable(architecture: Architecture): Set<string> {
  const starts = architecture.nodes.filter((node) => node.type === "client" || node.type === "browser-client").map((node) => node.id);
  const seen = new Set<string>(starts);
  const queue = [...starts];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) break;
    for (const edge of architecture.edges) {
      if (edge.source === id && !seen.has(edge.target)) {
        seen.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  return seen;
}

function effectiveHitRate(node: ArchitectureNode, now: number, fault: FaultInjection, warmed: boolean): number {
  if (fault.kind === "cache-failure" && now >= fault.atSec && (node.type === "redis-cache" || node.type === "cdn")) return 0;
  if (node.config.cacheHitRate <= 0) return 0;
  const ttl = Math.max(1, node.config.cacheTtlSec);
  const ageFactor = now < ttl ? (warmed ? 1 : now / Math.max(1, ttl * 0.25)) : 0.55;
  let hit = node.config.cacheHitRate * Math.min(1, ageFactor);
  if (node.config.hotKeyShare > 0.5) hit *= 0.92;
  if (!warmed && !node.config.stampedeProtection) hit *= 0.7;
  return Math.max(0, Math.min(0.98, hit));
}

function frontendModel(architecture: Architecture, workload: Workload, fault: FaultInjection) {
  const events = fault.kind === "event-flood" ? Math.max(workload.eventsPerSec, 5000) : workload.eventsPerSec;
  const globalStore = nodesOfType(architecture, "global-store")[0];
  const selectorStore = nodesOfType(architecture, "selector-store")[0];
  const list = nodesOfType(architecture, "virtualized-list")[0];
  const buffer = nodesOfType(architecture, "event-buffer")[0];
  const scheduler = nodesOfType(architecture, "render-scheduler")[0];
  const worker = nodesOfType(architecture, "web-worker")[0];
  const app = nodesOfType(architecture, "react-app")[0];

  const subscribers = selectorStore
    ? selectorStore.config.subscribersPerEvent
    : globalStore
      ? globalStore.config.subscribersPerEvent
      : 400;
  const mounted = list?.config.virtualized ? list.config.mountedComponents : (app?.config.mountedComponents ?? 400);
  const batchHz = buffer?.config.batchEvents || scheduler?.config.batchEvents
    ? Math.min(buffer?.config.maxRenderHz ?? 60, scheduler?.config.maxRenderHz ?? 60, 15)
    : 60;
  const updatesPerSec = Math.min(events, batchHz * (buffer ? 4 : 1) * (events > batchHz ? batchHz : events));
  const renderHz = Math.min(60, Math.max(1, buffer || scheduler ? batchHz : Math.min(60, events)));
  const workPerRender = subscribers * 0.012 + mounted * 0.02;
  const workerRelief = worker?.config.offloadToWorker ? 0.45 : 1;
  const mainThreadMsPerSec = renderHz * workPerRender * workerRelief * 8;
  const mainThreadUtilization = Math.min(1.8, mainThreadMsPerSec / 1000);
  const frameBudgetMs = 16.7;
  const renderMs = workPerRender * workerRelief * 8;
  const droppedFrames = renderMs > frameBudgetMs || mainThreadUtilization > 0.85
    ? Math.round(renderHz * Math.min(1, (renderMs / frameBudgetMs) - 0.4) * workload.durationSec)
    : 0;
  const longTask = renderMs > 50 || mainThreadUtilization > 1;
  return {
    events,
    subscribers,
    mounted,
    renderHz,
    updatesPerSec,
    mainThreadUtilization,
    droppedFrames: Math.max(0, droppedFrames),
    longTask,
    renderMs,
    selector: Boolean(selectorStore),
    virtualized: Boolean(list?.config.virtualized),
    batched: Boolean(buffer || scheduler),
    worker: Boolean(worker),
  };
}

function agenticOverlay(architecture: Architecture, workload: Workload, fault: FaultInjection, seedRng: () => number) {
  const notes: string[] = [];
  const llm = nodesOfType(architecture, "llm-provider")[0];
  const registry = nodesOfType(architecture, "tool-registry")[0];
  const semantic = nodesOfType(architecture, "semantic-retrieval")[0];
  const context = nodesOfType(architecture, "context-manager")[0];
  const budget = nodesOfType(architecture, "token-budget")[0];
  const auth = hasType(architecture, "rbac-service") || hasType(architecture, "guardrail");
  const approval = nodesOfType(architecture, "approval-gate")[0];
  const idempotency = hasType(architecture, "idempotency-store") || nodesOfType(architecture, "tool-execution").some((node) => node.config.idempotencyEnabled);
  const validator = hasType(architecture, "deterministic-validator") || hasType(architecture, "evaluation-engine");
  const injection = hasType(architecture, "prompt-injection-detector");
  const router = hasType(architecture, "model-router");
  const checkpoint = hasType(architecture, "checkpoint-store") || hasType(architecture, "workflow-engine");

  const exposedTools = semantic?.config.semanticDiscovery
    ? Math.min(semantic.config.exposedTools, registry?.config.exposedTools ?? semantic.config.exposedTools)
    : (registry?.config.exposedTools ?? 0);
  const toolTokens = exposedTools * (registry?.config.toolSchemaTokens ?? 180);
  const rawWindow = context?.config.contextCapacity || llm?.config.contextCapacity || 128000;
  const window = fault.kind === "context-overflow" && !context ? Math.round(rawWindow * 0.2) : rawWindow;
  const baseContext = 6000 + workload.tokensPerRun;
  const faultTokens = fault.kind === "context-overflow" ? 20000 : 0;
  const usedContext = baseContext + toolTokens + faultTokens;
  const overflow = usedContext > window;
  if (overflow) notes.push(`Context assembly needs about ${Math.round(usedContext)} tokens against a ${window} token window.`);
  if (exposedTools > 20 && !semantic) notes.push("A large tool registry is being placed in the model context on every call.");

  const runs = workload.agentRunsPerSec * workload.durationSec;
  const tokensPerRun = workload.tokensPerRun + toolTokens * 0.15;
  const tokenConsumption = runs * tokensPerRun;
  const budgetLimit = budget?.config.tokenBudget || nodesOfType(architecture, "agent-harness")[0]?.config.tokenBudget || 0;
  const budgetExceeded = budgetLimit > 0 && tokenConsumption > budgetLimit * Math.max(1, workload.durationSec / 10);

  let providerFactor = 1;
  if (fault.kind === "provider-outage") providerFactor = router ? 0.55 : 0.05;
  if (fault.kind === "provider-throttle") providerFactor = router ? 0.7 : 0.35;
  if (llm) {
    const rpmNeed = workload.agentRunsPerSec * 60;
    if (rpmNeed > llm.config.requestsPerMinute) {
      providerFactor *= llm.config.requestsPerMinute / rpmNeed;
      notes.push("Model request rate exceeds the provider RPM limit, so calls queue or fail.");
    }
  }

  const unauthorizedAttempts = fault.kind === "unauthorized-tool" ? Math.max(1, Math.round(runs * 0.08)) : 0;
  const unauthorizedExecutions = auth || approval ? 0 : unauthorizedAttempts;
  if (unauthorizedAttempts > 0 && unauthorizedExecutions === 0) {
    notes.push("Unauthorized tool proposals were blocked by an authorization or approval control.");
  }

  const crashAfterSideEffect = fault.kind === "duplicate-side-effect" || fault.kind === "worker-failure";
  const duplicateSideEffects = crashAfterSideEffect && !idempotency ? Math.max(1, Math.round(runs * 0.05)) : 0;
  if (duplicateSideEffects > 0) notes.push("A retry repeated an external side effect because no idempotency record was found.");

  const argumentChanged = fault.kind === "unauthorized-tool";
  const modifiedApprovalBypass = argumentChanged && approval && !approval.config.bindsApprovalToArgs ? 1 : 0;
  void injection;
  void seedRng;

  const quality = (semantic?.config.retrievalRelevance ?? 0.7) * (validator ? 0.96 : 0.8) * (overflow ? 0.2 : 1);
  return {
    exposedTools,
    usedContext,
    window,
    overflow,
    tokenConsumption,
    budgetExceeded,
    providerFactor,
    unauthorizedExecutions: auth ? modifiedApprovalBypass : unauthorizedExecutions + modifiedApprovalBypass,
    duplicateSideEffects,
    checkpoint,
    quality,
    notes,
    hasLlm: Boolean(llm),
    hasApproval: Boolean(approval),
    approvalBound: Boolean(approval?.config.bindsApprovalToArgs),
  };
}

function applyFault(runtimes: NodeRuntime[], fault: FaultInjection, now: number, architecture: Architecture) {
  if (now + 1e-6 < fault.atSec || fault.kind === "none") return;
  const justTriggered = now - TICK_SEC < fault.atSec;
  if (!justTriggered && fault.kind !== "az-outage") {
    // keep already-applied downtime windows
  }
  if (fault.kind === "primary-failure") {
    for (const runtime of runtimes) {
      if (runtime.node.type !== "postgres" && runtime.node.type !== "sharded-db") continue;
      const standby = architecture.nodes.find((node) => node.type === "db-standby");
      const failover = standby ? Math.max(1, standby.config.failoverSec || 8) : Number.POSITIVE_INFINITY;
      runtime.downUntil = fault.atSec + failover;
      runtime.detail = standby
        ? `Primary failed. Standby promotion takes ${failover}s.`
        : "Primary failed and no standby is configured.";
    }
  }
  if (fault.kind === "worker-failure") {
    for (const runtime of runtimes) {
      if (runtime.node.type === "worker" || runtime.node.type === "agent-harness") {
        runtime.downUntil = Math.max(runtime.downUntil, fault.atSec + 6);
        runtime.detail = "Worker process crashed. In-flight work is unfinished.";
      }
    }
  }
  if (fault.kind === "cache-failure") {
    for (const runtime of runtimes) {
      if (runtime.node.type === "redis-cache") {
        runtime.detail = "Cache is unavailable. Reads fall through to the datastore.";
      }
    }
  }
}

export function runSimulation(input: SimulationInput): SimulationResult {
  const rng = createRng(input.seed);
  const { architecture, workload, fault } = input;
  const duration = Math.max(5, workload.durationSec);
  const ticks = Math.round(duration / TICK_SEC);
  const live = reachable(architecture);
  const runtimes: NodeRuntime[] = architecture.nodes.map((node) => ({
    node,
    queue: 0,
    processed: 0,
    rejected: 0,
    errors: 0,
    offered: 0,
    utilization: 0,
    latencyMs: node.config.processingMs,
    downUntil: 0,
    health: "healthy",
    detail: live.has(node.id) || node.type === "client" || node.type === "browser-client" ? "Idle until traffic arrives." : "Not reachable from a client.",
  }));
  const byId = new Map(runtimes.map((runtime) => [runtime.node.id, runtime]));

  const latencySamples: number[] = [];
  const timeline: TimePoint[] = [];
  let completed = 0;
  let failed = 0;
  let offeredTotal = 0;
  let downtimeTicks = 0;
  let recoverySec = 0;
  let dataLoss = 0;
  let cost = 0;
  let queuePeak = 0;
  let staleReads = 0;
  let reads = 0;
  const notes: string[] = [SIMULATION_DISCLAIMER];

  const frontend = input.track === "frontend" ? frontendModel(architecture, workload, fault) : null;
  const agentic = input.track === "agentic" ? agenticOverlay(architecture, workload, fault, rng) : null;
  if (agentic) notes.push(...agentic.notes);
  if (frontend) {
    notes.push("Browser figures come from a conceptual render model, not a React profiler.");
  }

  const caches = architecture.nodes.filter((node) => node.type === "redis-cache" || node.type === "cdn" || node.type === "server-state-cache");
  const queues = architecture.nodes.filter((node) => node.type === "message-queue" || node.type === "event-stream");
  const hasQueue = queues.length > 0;
  const workers = architecture.nodes.filter((node) => node.type === "worker" || node.type === "agent-harness");

  for (let tick = 0; tick < ticks; tick += 1) {
    const now = tick * TICK_SEC;
    applyFault(runtimes, fault, now, architecture);

    let arrival = workload.arrivalRps * jitter(rng, 0.03);
    if (fault.kind === "traffic-burst" && now >= fault.atSec && now < fault.atSec + 8) arrival *= 3;
    if (fault.kind === "sustained-overload") arrival *= 2.4;
    if (fault.kind === "retry-storm" && now >= fault.atSec) arrival *= 1.8;
    if (input.track === "agentic") arrival = Math.max(arrival, workload.agentRunsPerSec) * (agentic?.providerFactor ?? 1);
    if (input.track === "frontend") arrival = Math.max(1, (frontend?.renderHz ?? 1));

    const offered = arrival * TICK_SEC;
    offeredTotal += offered;

    let cacheAbsorbed = 0;
    for (const cache of caches) {
      const runtime = byId.get(cache.id);
      if (!runtime || !live.has(cache.id)) continue;
      const hit = effectiveHitRate(cache, now, fault, now > 2);
      const hits = offered * workload.readRatio * hit;
      cacheAbsorbed += hits;
      runtime.offered += offered * workload.readRatio;
      runtime.processed += hits;
      runtime.utilization = Math.min(1.5, (offered * workload.readRatio) / Math.max(1, nodeCapacity(cache, now, fault, runtime) * TICK_SEC));
      runtime.health = fault.kind === "cache-failure" && now >= fault.atSec ? "unavailable" : runtime.utilization > 0.85 ? "warn" : "healthy";
      if (cache.config.cacheTtlSec > 0 && cache.config.cacheTtlSec < 15) staleReads += offered * workload.readRatio * 0.02;
      reads += offered * workload.readRatio;
      cost += hits * cache.config.costPerOperation;
    }

    const downstreamOffer = Math.max(0, offered - cacheAbsorbed * 0.85);
    let tickFailed = 0;
    let tickQueue = 0;
    let tickUtil = 0;
    let utilCount = 0;
    let pathLatency = 0;
    let bottleneck: NodeRuntime | null = null;

    const ordered = [...runtimes].sort((a, b) => a.node.position.x - b.node.position.x);
    let remaining = downstreamOffer;

    for (const runtime of ordered) {
      const node = runtime.node;
      if (node.type === "client" || node.type === "browser-client" || node.type === "redis-cache" || node.type === "cdn") continue;
      if (!live.has(node.id)) {
        runtime.health = "unavailable";
        continue;
      }
      if (node.type === "db-standby" && fault.kind !== "primary-failure") continue;
      if (node.type === "read-replica") {
        remaining = Math.max(0, remaining - remaining * workload.readRatio * 0.5);
      }

      const capacityPerSec = nodeCapacity(node, now, fault, runtime);
      const capacity = capacityPerSec * TICK_SEC;
      let demand = remaining;
      if (node.type === "postgres" || node.type === "sharded-db") {
        const writeDemand = remaining * workload.writeRatio;
        const readDemand = remaining * workload.readRatio;
        const replicas = architecture.nodes.filter((item) => item.type === "read-replica" && live.has(item.id));
        const replicaRead = replicas.reduce((sum, item) => sum + item.config.readCapacity, 0) * TICK_SEC;
        demand = writeDemand + Math.max(0, readDemand - replicaRead);
        reads += readDemand;
        if (replicas.some((item) => item.config.replicationLagMs > 250)) {
          staleReads += readDemand * 0.08;
        }
      }
      if (node.type === "message-queue" || node.type === "event-stream") {
        demand = remaining;
      }
      if ((node.type === "worker" || node.type === "agent-harness") && hasQueue) {
        const queueRuntime = queues.map((queue) => byId.get(queue.id)).find(Boolean);
        demand = queueRuntime ? Math.min(remaining + queueRuntime.queue, capacity * 1.2 + queueRuntime.queue) : remaining;
      }

      runtime.offered += demand;
      const available = isDown(runtime, now) ? 0 : capacity;
      if (available <= 0) {
        runtime.errors += demand;
        runtime.health = "unavailable";
        runtime.detail = runtime.detail || `${node.label} has no serving capacity.`;
        tickFailed += demand;
        downtimeTicks += 1;
        remaining = 0;
        bottleneck = runtime;
        pathLatency += 5000;
        continue;
      }

      const canTake = available;
      const queued = runtime.queue;
      const work = demand + queued;
      let served = Math.min(work, canTake);
      let leftover = Math.max(0, work - served);

      const bounded = node.config.queueDepthLimit > 0 || node.config.admissionControl;
      const limit = node.config.queueDepthLimit > 0 ? node.config.queueDepthLimit : node.config.admissionControl ? Math.max(50, canTake * 8) : 0;
      if (bounded && leftover > limit) {
        const reject = leftover - limit;
        runtime.rejected += reject;
        leftover = limit;
        tickFailed += reject;
      }

      if (node.type === "message-queue" && node.config.queueDepthLimit === 0) {
        // unbounded queues absorb leftover instead of dropping, until memory is modeled as a soft cap
        const softCap = 250000;
        if (leftover > softCap) {
          runtime.rejected += leftover - softCap;
          tickFailed += leftover - softCap;
          leftover = softCap;
        }
      }

      runtime.queue = leftover;
      runtime.processed += served;
      runtime.utilization = canTake > 0 ? Math.min(2, work / canTake) : 1;
      const waitMs = capacityPerSec > 0 ? (runtime.queue / capacityPerSec) * 1000 : 8000;
      runtime.latencyMs = node.config.processingMs + waitMs;
      pathLatency += runtime.latencyMs;
      tickQueue = Math.max(tickQueue, runtime.queue);
      queuePeak = Math.max(queuePeak, runtime.queue);
      tickUtil += Math.min(1.5, runtime.utilization);
      utilCount += 1;
      cost += served * node.config.costPerOperation;

      const randomFail = rng() < node.config.failureProbability * 0.15;
      if (randomFail) {
        runtime.errors += served * 0.02;
        tickFailed += served * 0.02;
      }

      if (runtime.utilization > 1.05 || runtime.queue > canTake * 4) {
        runtime.health = "saturated";
        runtime.detail = `${node.label} is receiving more work than it can finish. Queue depth is ${runtime.queue.toFixed(0)}.`;
        bottleneck = runtime;
      } else if (runtime.utilization > 0.8) {
        runtime.health = "warn";
        runtime.detail = `${node.label} is approaching capacity at ${(runtime.utilization * 100).toFixed(0)}% utilization.`;
      } else {
        runtime.health = "healthy";
        runtime.detail = `${node.label} is keeping up.`;
      }

      if (node.config.retryPolicy !== "none" && runtime.rejected > 0 && fault.kind === "retry-storm") {
        remaining = served + runtime.rejected * 0.4;
      } else       if (node.type === "message-queue" || node.type === "event-stream") {
        const workerCapacity = workers.reduce((sum, worker) => {
          const workerRuntime = byId.get(worker.id);
          if (!workerRuntime || isDown(workerRuntime, now)) return sum;
          return sum + nodeCapacity(worker, now, fault, workerRuntime) * TICK_SEC;
        }, 0);
        runtime.queue += served;
        const drained = Math.min(runtime.queue, workerCapacity || served);
        runtime.queue = Math.max(0, runtime.queue - drained);
        const depthLimit = node.config.queueDepthLimit;
        if (depthLimit > 0 && runtime.queue > depthLimit) {
          const reject = runtime.queue - depthLimit;
          runtime.queue = depthLimit;
          runtime.rejected += reject;
          tickFailed += reject;
        }
        remaining = drained;
        served = drained;
        tickQueue = Math.max(tickQueue, runtime.queue);
        queuePeak = Math.max(queuePeak, runtime.queue);
      } else {
        remaining = served;
      }

      if (node.type === "rate-limiter" && node.config.admissionControl) {
        const allowed = node.config.capacityPerReplica * TICK_SEC;
        if (demand > allowed) {
          tickFailed += demand - allowed;
          remaining = Math.min(remaining, allowed);
        }
      }
    }

    if (live.size <= 1) {
      tickFailed += offered;
      pathLatency = 0;
      notes.push("Traffic has nowhere to go because the client is not connected to the rest of the architecture.");
    }

    const asyncEdge = architecture.edges.some((edge) => edge.kind === "async");
    const observedLatency = asyncEdge ? Math.min(pathLatency, pathLatency * 0.35 + 40) : pathLatency;
    const successes = live.size <= 1 ? 0 : Math.max(0, Math.min(offered, remaining));
    completed += successes;
    failed += tickFailed;
    if (tickFailed > 0 && fault.kind === "worker-failure") {
      const queue = queues[0];
      const lease = queue && queue.config.visibilityTimeoutSec > 0;
      if (!lease) dataLoss += tickFailed * 0.5;
    }

    for (let i = 0; i < Math.min(8, Math.ceil(successes)); i += 1) {
      latencySamples.push(Math.max(1, observedLatency * jitter(rng, 0.08)));
    }
    if (tickFailed > 0) latencySamples.push(observedLatency + 1500);

    if (fault.kind === "primary-failure" && now >= fault.atSec) {
      const primary = runtimes.find((runtime) => runtime.node.type === "postgres" || runtime.node.type === "sharded-db");
      if (primary && now < primary.downUntil) recoverySec = primary.downUntil - fault.atSec;
      else if (primary && Number.isFinite(primary.downUntil)) recoverySec = Math.max(recoverySec, primary.downUntil - fault.atSec);
    }

    timeline.push({
      t: Number(now.toFixed(1)),
      throughput: successes / TICK_SEC,
      p95Ms: observedLatency,
      errorRate: offered > 0 ? tickFailed / offered : 0,
      queueDepth: tickQueue,
      utilization: utilCount > 0 ? tickUtil / utilCount : 0,
    });

    if (bottleneck && tick === ticks - 1) {
      notes.push(`Bottleneck observed at ${bottleneck.node.label}.`);
    }
  }

  if (frontend) {
    if (frontend.longTask) notes.push("Main-thread work exceeds a frame budget, so input and animation stall.");
    if (!frontend.selector) notes.push("A wide subscription means one event can wake far more components than changed.");
    if (!frontend.batched && frontend.events > 60) notes.push("Events are arriving faster than the display can usefully commit.");
  }

  if (agentic?.overflow) {
    failed += offeredTotal * 0.45;
    completed *= 0.55;
  }
  if (agentic?.budgetExceeded) {
    failed += offeredTotal * 0.25;
    notes.push("Token budget was exhausted, so additional agent runs were refused.");
  }
  if (agentic && !agentic.hasLlm && input.track === "agentic") {
    failed += offeredTotal * 0.8;
    notes.push("No LLM provider is connected, so agent runs cannot complete.");
  }

  latencySamples.sort((a, b) => a - b);
  const errorRate = offeredTotal > 0 ? Math.min(1, failed / offeredTotal) : 1;
  const availability = Math.max(0, 1 - downtimeTicks / Math.max(1, ticks * Math.max(1, runtimes.length)) - errorRate * 0.5);

  let duplicateSideEffects = agentic?.duplicateSideEffects ?? 0;
  if (fault.kind === "duplicate-side-effect" && !hasType(architecture, "idempotency-store")) {
    duplicateSideEffects = Math.max(duplicateSideEffects, 3);
  }
  if (fault.kind === "offline-reconnect" && !hasType(architecture, "offline-sync") && !hasType(architecture, "indexeddb")) {
    dataLoss += 12;
    notes.push("Refresh or reconnect lost in-memory client state.");
  }

  const nodeSamples: NodeSample[] = runtimes.map((runtime) => ({
    nodeId: runtime.node.id,
    label: runtime.node.label,
    type: runtime.node.type,
    utilization: Number(runtime.utilization.toFixed(3)),
    queueDepth: Number(runtime.queue.toFixed(1)),
    throughput: Number((runtime.processed / duration).toFixed(2)),
    latencyMs: Number(runtime.latencyMs.toFixed(1)),
    errorRate: runtime.offered > 0 ? Number((runtime.errors / runtime.offered).toFixed(3)) : 0,
    health: runtime.health,
    detail: runtime.detail,
  }));

  const bottleneckNode = [...nodeSamples].sort((a, b) => b.utilization - a.utilization || b.queueDepth - a.queueDepth)[0];

  let p95 = percentile(latencySamples, 95);
  let p50 = percentile(latencySamples, 50);
  let p99 = percentile(latencySamples, 99);
  if (frontend) {
    p50 = frontend.renderMs;
    p95 = frontend.renderMs * 1.4;
    p99 = frontend.renderMs * 1.8;
  }

  const throughput = completed / duration;
  if (agentic) cost += (agentic.tokenConsumption / 1000) * 0.002;

  const result: SimulationResult = {
    id: createId("sim"),
    engineVersion: "coordinate-timestep-v1",
    seed: input.seed,
    architectureRevision: architecture.revision,
    durationSec: duration,
    throughput: Number(throughput.toFixed(2)),
    p50Ms: Number(p50.toFixed(1)),
    p95Ms: Number(p95.toFixed(1)),
    p99Ms: Number(p99.toFixed(1)),
    errorRate: Number(errorRate.toFixed(4)),
    availability: Number(Math.min(1, availability).toFixed(4)),
    recoverySec: Number(recoverySec.toFixed(1)),
    dataLoss: Number(dataLoss.toFixed(1)),
    duplicateSideEffects,
    unauthorizedExecutions: agentic?.unauthorizedExecutions ?? 0,
    contextOverflows: agentic?.overflow ? 1 : 0,
    tokenConsumption: Number((agentic?.tokenConsumption ?? 0).toFixed(0)),
    estimatedCostUsd: Number(cost.toFixed(4)),
    staleReadRate: reads > 0 ? Number((staleReads / reads).toFixed(4)) : 0,
    droppedFrames: frontend?.droppedFrames ?? 0,
    mainThreadUtilization: Number((frontend?.mainThreadUtilization ?? 0).toFixed(3)),
    queueDepthPeak: Number(queuePeak.toFixed(1)),
    databaseDemand: Number(
      (
        runtimes
          .filter((runtime) => runtime.node.type === "postgres" || runtime.node.type === "sharded-db" || runtime.node.type === "read-replica")
          .reduce((sum, runtime) => sum + runtime.offered, 0) / duration
      ).toFixed(2),
    ),
    lightTenantCompletion: lightTenantScore(architecture, workload, fault),
    redeliveredWork: leaseRedelivery(architecture, fault),
    renderUnits: frontend ? Number((frontend.subscribers * frontend.renderHz).toFixed(1)) : 0,
    workflowRecovered: 0,
    blindRetries: 0,
    alteredExecutions: 0,
    reauthorizationEnforced: 0,
    unknownOutcomesPreserved: 0,
    safeResolutions: 0,
    workflowFinalState: "",
    workflowTrace: [],
    timeline,
    nodes: nodeSamples,
    bottleneckNodeId: bottleneckNode?.nodeId ?? null,
    bottleneckLabel: bottleneckNode?.label ?? null,
    notes: [...new Set(notes)],
    disclaimer: SIMULATION_DISCLAIMER,
  };

  if (isWorkflowFault(fault.kind)) {
    const workflow = simulateCampaignWorkflow(architecture, fault.kind, input.seed);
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

  return result;
}

function lightTenantScore(architecture: Architecture, workload: Workload, fault: FaultInjection): number {
  const fair =
    architecture.nodes.some((node) => node.config.fairScheduling || node.config.scheduling === "fair" || node.config.perTenantLimit > 0) ||
    hasType(architecture, "agent-orchestrator");
  if (fault.kind !== "tenant-starvation" && workload.heavyTenantShare < 0.7) return 1;
  return fair ? 0.92 : 0.35;
}

function leaseRedelivery(architecture: Architecture, fault: FaultInjection): number {
  if (fault.kind !== "worker-failure") return 0;
  const queue = architecture.nodes.find((node) => node.type === "message-queue" || node.type === "event-stream");
  if (queue && queue.config.visibilityTimeoutSec > 0) return 1;
  return 0;
}

export function compareSimulations(before: SimulationResult, after: SimulationResult) {
  return {
    throughputDelta: Number((after.throughput - before.throughput).toFixed(2)),
    p95Delta: Number((after.p95Ms - before.p95Ms).toFixed(1)),
    errorDelta: Number((after.errorRate - before.errorRate).toFixed(4)),
    costDelta: Number((after.estimatedCostUsd - before.estimatedCostUsd).toFixed(4)),
  };
}
