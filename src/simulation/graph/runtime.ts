import { createRng } from "../rng";
import type { FaultInjection, Workload } from "../types";
import type { Track } from "../../domain/types";
import { effectiveHitRate, proportionalGrants, tickCapacity } from "./capacity";
import { reachableNodeIds } from "./compile";
import {
  CONSERVATION_EPSILON,
  MAX_HOPS,
  MAX_PARCELS_PER_RUN,
  MAX_PARCELS_PER_TICK,
  TICK_SEC,
  type CapacityGrant,
  type CohortLatency,
  type CompiledEdge,
  type CompiledGraph,
  type CompiledNode,
  type ConservationReport,
  type SimulationDiagnostic,
  type TrafficClass,
} from "./types";

interface Cohort {
  causationId: string;
  parentCausationId: string | null;
  child: boolean;
  attempt: number;
  trafficClass: TrafficClass;
  tenantId: string;
  amount: number;
  serviceMs: number;
  queueWaitMs: number;
  ingressTick: number;
  hops: number;
  availableTick: number;
  availableMicrostep: number;
  sawAsync: boolean;
  contextIds: string[];
  budgetIds: string[];
}

interface Origin {
  causationId: string;
  amount: number;
  completedAmount: number;
  failedAmount: number;
  accepted: boolean;
  completed: boolean;
  failed: boolean;
  child: boolean;
  parentCausationId: string | null;
  sliceId: string | null;
  expectedChildren: number;
  finishedChildren: number;
  failedChildren: number;
  maxChildLatency: number;
  latencyMs: number;
  sawAsync: boolean;
  tenantId: string;
  lightTenant: boolean;
}

interface NodeStat {
  offered: number;
  processed: number;
  errors: number;
  queue: number;
  closingQueue: number;
  capacity: number;
  latencyMs: number;
}

export interface RuntimeReport {
  diagnostics: SimulationDiagnostic[];
  conservation: ConservationReport;
  grants: CapacityGrant[];
  cohortLatencies: CohortLatency[];
  origins: Origin[];
  nodeStats: Map<string, NodeStat>;
  timeline: Array<{ t: number; throughput: number; p95Ms: number; errorRate: number; queueDepth: number; utilization: number }>;
  dataLoss: number;
  tokenConsumption: number;
  contextOverflows: number;
  budgetLimited: boolean;
  lightIngress: number;
  lightCompleted: number;
  redeliveredWork: number;
  databaseDemand: number;
  reads: number;
  staleReads: number;
  queueDepthPeak: number;
  notes: string[];
  durationSec: number;
}

function edgeBetween(graph: CompiledGraph, source: string, target: string): CompiledEdge | undefined {
  return graph.edges.find((edge) => edge.source === source && edge.target === target);
}

function hashRoll(seed: number, key: string): number {
  let hash = seed >>> 0;
  for (let i = 0; i < key.length; i += 1) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619) >>> 0;
  return (hash % 10000) / 10000;
}

function emptyConservation(): ConservationReport {
  return {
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
  };
}

function outstandingAmount(origin: Origin): number {
  return Math.max(0, origin.amount - origin.completedAmount - origin.failedAmount);
}

function ledgerOutstanding(origins: Origin[], child: boolean): number {
  return origins.filter((origin) => origin.child === child).reduce((sum, origin) => sum + outstandingAmount(origin), 0);
}

function stableNodeKey(graph: CompiledGraph, node: CompiledNode): string {
  const successors = node.successorIds
    .map((id) => graph.nodes.find((item) => item.id === id)?.type ?? "")
    .sort((a, b) => a.localeCompare(b))
    .join(",");
  return `${node.type}|${successors}|${node.config.failureProbability}|${node.config.capacityPerReplica}|${node.config.replicas}|${node.config.retryPolicy}|${node.config.maxRetries}`;
}

function cloneCohort(cohort: Cohort, amount: number): Cohort {
  return { ...cohort, amount, contextIds: [...cohort.contextIds], budgetIds: [...cohort.budgetIds] };
}

function rememberId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids : [...ids, id];
}

function governCohort(cohort: Cohort, node: CompiledNode, graph: CompiledGraph): Cohort {
  let contextIds = cohort.contextIds;
  let budgetIds = cohort.budgetIds;
  if (node.type === "context-manager") contextIds = rememberId(contextIds, node.id);
  const budgetNode =
    node.type === "token-budget" || node.type === "agent-harness" || node.type === "agent-orchestrator" || node.type === "specialized-agent";
  if (budgetNode && node.config.tokenBudget > 0) budgetIds = rememberId(budgetIds, node.id);
  if (node.mode === "staged") {
    for (const successorId of node.successorIds) {
      const successor = graph.nodes.find((item) => item.id === successorId);
      if (successor?.type === "token-budget" && successor.config.tokenBudget > 0) budgetIds = rememberId(budgetIds, successor.id);
    }
  }
  return { ...cohort, contextIds, budgetIds };
}

function fairScheduling(node: CompiledNode): boolean {
  return node.config.fairScheduling || node.config.scheduling === "fair" || node.config.perTenantLimit > 0;
}

function allocateService(cohorts: Cohort[], serveAmount: number, node: CompiledNode, used: Map<string, number>): number[] {
  const shares = cohorts.map(() => 0);
  const total = cohorts.reduce((sum, cohort) => sum + cohort.amount, 0);
  if (total <= CONSERVATION_EPSILON || serveAmount <= CONSERVATION_EPSILON) return shares;
  if (serveAmount + CONSERVATION_EPSILON >= total && node.config.perTenantLimit <= 0) {
    return cohorts.map((cohort) => cohort.amount);
  }
  const groups = new Map<string, number[]>();
  cohorts.forEach((cohort, index) => {
    const list = groups.get(cohort.tenantId) ?? [];
    list.push(index);
    groups.set(cohort.tenantId, list);
  });
  const demandOf = (indexes: number[]) => indexes.reduce((sum, index) => sum + cohorts[index].amount, 0);
  const cap = node.config.perTenantLimit > 0 ? node.config.perTenantLimit * TICK_SEC : Number.POSITIVE_INFINITY;
  const roomOf = (id: string, already: number) => Math.max(0, cap - (used.get(id) ?? 0) - already);
  const quotas = new Map<string, number>();
  let remaining = Math.min(serveAmount, total);
  const tenantIds = [...groups.keys()];
  if (fairScheduling(node)) {
    let active = tenantIds.filter((id) => demandOf(groups.get(id) ?? []) > CONSERVATION_EPSILON);
    for (let pass = 0; pass < tenantIds.length + 2 && remaining > CONSERVATION_EPSILON && active.length > 0; pass += 1) {
      const slice = remaining / active.length;
      const next: string[] = [];
      for (const id of active) {
        const indexes = groups.get(id) ?? [];
        const already = quotas.get(id) ?? 0;
        const room = Math.min(demandOf(indexes) - already, roomOf(id, already));
        const grant = Math.max(0, Math.min(room, slice));
        quotas.set(id, already + grant);
        remaining -= grant;
        if (room - grant > CONSERVATION_EPSILON) next.push(id);
      }
      active = next;
    }
  } else {
    const ordered = tenantIds.sort((a, b) => Number(a.startsWith("light-")) - Number(b.startsWith("light-")) || a.localeCompare(b));
    for (const id of ordered) {
      const grant = Math.max(0, Math.min(demandOf(groups.get(id) ?? []), roomOf(id, 0), remaining));
      quotas.set(id, grant);
      remaining -= grant;
    }
  }
  for (const [id, indexes] of groups) {
    const demand = demandOf(indexes);
    const grant = quotas.get(id) ?? 0;
    let assigned = 0;
    indexes.forEach((index, offset) => {
      const share = offset === indexes.length - 1 ? Math.max(0, grant - assigned) : demand > 0 ? cohorts[index].amount * (grant / demand) : 0;
      shares[index] = Math.min(cohorts[index].amount, share);
      assigned += shares[index];
    });
    if (node.config.perTenantLimit > 0) used.set(id, (used.get(id) ?? 0) + assigned);
  }
  return shares;
}

function tenantShares(workload: Workload): Array<{ tenantId: string; share: number; light: boolean }> {
  if (workload.tenants <= 1) return [{ tenantId: "solo", share: 1, light: false }];
  const heavyShare = Math.max(0, Math.min(1, workload.heavyTenantShare));
  const lightShare = Math.max(0, 1 - heavyShare);
  const lightCount = Math.max(1, workload.tenants - 1);
  const shares = [{ tenantId: "heavy", share: heavyShare, light: false }];
  for (let index = 0; index < lightCount; index += 1) {
    shares.push({ tenantId: `light-${index}`, share: lightShare / lightCount, light: true });
  }
  return shares.filter((item) => item.share > CONSERVATION_EPSILON);
}

export function runCompiledGraph(
  graph: CompiledGraph,
  workload: Workload,
  fault: FaultInjection,
  seed: number,
  track: Track,
): RuntimeReport {
  const rng = createRng(seed);
  void rng;
  const duration = Math.max(5, workload.durationSec);
  const ticks = Math.round(duration / TICK_SEC);
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const live = reachableNodeIds(graph);
  const inboxes = new Map<string, Cohort[]>();
  for (const node of graph.nodes) inboxes.set(node.id, []);
  const origins: Origin[] = [];
  const grants: CapacityGrant[] = [];
  const cohortLatencies: CohortLatency[] = [];
  const diagnostics: SimulationDiagnostic[] = [];
  const notes: string[] = [];
  const nodeStats = new Map<string, NodeStat>();
  for (const node of graph.nodes) {
    nodeStats.set(node.id, { offered: 0, processed: 0, errors: 0, queue: 0, closingQueue: 0, capacity: 0, latencyMs: node.config.processingMs });
  }
  const downUntil = new Map<string, number>();
  const timeline: RuntimeReport["timeline"] = [];
  let parcelsRun = 0;
  let dataLoss = 0;
  let tokenConsumption = 0;
  let contextOverflows = 0;
  let budgetLimited = false;
  let redeliveredWork = 0;
  let databaseDemand = 0;
  let reads = 0;
  let staleReads = 0;
  let queueDepthPeak = 0;
  let causationSeq = 0;
  const conservation = emptyConservation();
  const liveNodes = graph.nodes.filter((node) => live.has(node.id));
  const registry = liveNodes
    .filter((node) => node.type === "tool-registry")
    .sort((a, b) => b.config.exposedTools - a.config.exposedTools || b.config.toolSchemaTokens - a.config.toolSchemaTokens)[0];
  const semantic = liveNodes
    .filter((node) => node.type === "semantic-retrieval")
    .sort((a, b) => a.config.exposedTools - b.config.exposedTools)[0];
  const exposedTools = semantic?.config.semanticDiscovery
    ? Math.min(semantic.config.exposedTools, registry?.config.exposedTools ?? semantic.config.exposedTools)
    : (registry?.config.exposedTools ?? 0);
  const toolTokens = exposedTools * (registry?.config.toolSchemaTokens ?? 180);
  const usedContext = 6000 + workload.tokensPerRun + toolTokens + (fault.kind === "context-overflow" ? 20000 : 0);
  const tokensPerExecutedRun = workload.tokensPerRun + toolTokens * 0.15;
  const budgetUsed = new Map<string, number>();
  const budgetScale = Math.max(1, duration / 10);
  const pathWindow = (provider: CompiledNode, cohort: Cohort) => {
    const managers = cohort.contextIds
      .map((id) => nodes.get(id))
      .filter((node): node is CompiledNode => node?.type === "context-manager");
    const capacities = [provider.config.contextCapacity, ...managers.map((node) => node.config.contextCapacity)].filter((capacity) => capacity > 0);
    const rawWindow = capacities.length > 0 ? Math.min(...capacities) : 128000;
    return fault.kind === "context-overflow" && managers.length === 0 ? Math.round(rawWindow * 0.2) : rawWindow;
  };
  const pathBudgets = (cohort: Cohort) =>
    cohort.budgetIds
      .map((id) => nodes.get(id))
      .filter((node): node is CompiledNode => Boolean(node && node.config.tokenBudget > 0))
      .map((node) => ({ id: node.id, limit: node.config.tokenBudget * budgetScale }));

  const syncTerminal = (origin: Origin) => {
    origin.completed = origin.completedAmount > CONSERVATION_EPSILON && outstandingAmount(origin) <= CONSERVATION_EPSILON && origin.failedAmount <= CONSERVATION_EPSILON;
    origin.failed = origin.failedAmount > CONSERVATION_EPSILON && outstandingAmount(origin) <= CONSERVATION_EPSILON && origin.completedAmount <= CONSERVATION_EPSILON;
  };

  const notifyParent = (origin: Origin) => {
    const parent = origin.parentCausationId ? origins.find((item) => item.causationId === origin.parentCausationId) : undefined;
    if (!parent) return;
    const children = origins.filter((item) => item.parentCausationId === parent.causationId);
    const slices = new Map<string, Origin[]>();
    for (const child of children) {
      const key = child.sliceId ?? child.causationId;
      const list = slices.get(key) ?? [];
      list.push(child);
      slices.set(key, list);
    }
    let completedAmount = 0;
    let failedAmount = 0;
    let latency = 0;
    for (const siblings of slices.values()) {
      const sliceAmount = siblings[0]?.amount ?? 0;
      const settled = siblings.every((child) => outstandingAmount(child) <= CONSERVATION_EPSILON);
      if (!settled || siblings.length === 0) continue;
      const sliceCompleted = Math.min(...siblings.map((child) => child.completedAmount));
      const sliceFailed = siblings.some((child) => child.failedAmount > CONSERVATION_EPSILON) ? Math.max(0, sliceAmount - sliceCompleted) : 0;
      completedAmount += sliceCompleted;
      failedAmount += sliceFailed;
      latency = Math.max(latency, ...siblings.map((child) => child.latencyMs));
    }
    const gained = Math.max(0, completedAmount - parent.completedAmount);
    parent.completedAmount = Math.min(parent.amount, completedAmount);
    parent.failedAmount = Math.min(parent.amount - parent.completedAmount, failedAmount);
    parent.latencyMs = latency;
    syncTerminal(parent);
    if (gained > CONSERVATION_EPSILON) {
      cohortLatencies.push({ causationId: parent.causationId, latencyMs: parent.latencyMs, amount: gained });
    }
    if (parent.child) notifyParent(parent);
  };

  const markFailure = (cohort: Cohort) => {
    const origin = origins.find((item) => item.causationId === cohort.causationId);
    if (!origin || origin.expectedChildren > 0) return;
    const add = Math.min(cohort.amount, outstandingAmount(origin));
    if (add <= CONSERVATION_EPSILON) return;
    origin.failedAmount += add;
    origin.latencyMs = cohort.serviceMs + cohort.queueWaitMs;
    syncTerminal(origin);
    if (origin.child) notifyParent(origin);
  };

  const markSuccess = (cohort: Cohort) => {
    const origin = origins.find((item) => item.causationId === cohort.causationId);
    if (!origin || origin.expectedChildren > 0) return;
    const add = Math.min(cohort.amount, outstandingAmount(origin));
    if (add <= CONSERVATION_EPSILON) return;
    origin.completedAmount += add;
    origin.latencyMs = cohort.serviceMs + cohort.queueWaitMs;
    syncTerminal(origin);
    cohortLatencies.push({ causationId: origin.causationId, latencyMs: origin.latencyMs, amount: add });
    if (origin.child) notifyParent(origin);
  };

  const enqueue = (nodeId: string, cohort: Cohort) => {
    const inbox = inboxes.get(nodeId);
    if (!inbox) return;
    inbox.push(cohort);
    parcelsRun += 1;
  };

  const deliver = (source: CompiledNode, targetId: string, cohort: Cohort, tick: number, microstep: number) => {
    const edge = edgeBetween(graph, source.id, targetId);
    const next = cloneCohort(cohort, cohort.amount);
    next.hops += 1;
    if (next.hops > MAX_HOPS) {
      markFailure(next);
      notes.push("hop-budget-exceeded");
      return;
    }
    if (edge?.kind === "async") {
      next.sawAsync = true;
      next.availableTick = tick + 1;
      next.availableMicrostep = 0;
    } else if (microstep + 1 < MAX_HOPS) {
      next.availableTick = tick;
      next.availableMicrostep = microstep + 1;
    } else {
      next.availableTick = tick + 1;
      next.availableMicrostep = 0;
    }
    enqueue(targetId, next);
  };

  for (let tick = 0; tick < ticks; tick += 1) {
    const now = tick * TICK_SEC;
    let parcelsTick = 0;
    const opening = ledgerOutstanding(origins, false);
    const childOpening = ledgerOutstanding(origins, true);
    let tickIngress = 0;
    let childIngress = 0;
    const successBefore = origins.filter((origin) => !origin.child).reduce((sum, origin) => sum + origin.completedAmount, 0);
    const failBefore = origins.filter((origin) => !origin.child).reduce((sum, origin) => sum + origin.failedAmount, 0);
    const childSuccessBefore = origins.filter((origin) => origin.child).reduce((sum, origin) => sum + origin.completedAmount, 0);
    const childFailBefore = origins.filter((origin) => origin.child).reduce((sum, origin) => sum + origin.failedAmount, 0);

    if (fault.kind === "primary-failure" && now + 1e-9 >= fault.atSec) {
      for (const node of graph.nodes) {
        if (node.type !== "postgres" && node.type !== "sharded-db") continue;
        const standbyEdge = graph.edges.find((edge) => edge.source === node.id && nodes.get(edge.target)?.type === "db-standby");
        const standby = standbyEdge ? nodes.get(standbyEdge.target) : undefined;
        const failover = standby ? Math.max(1, standby.config.failoverSec || 8) : Number.POSITIVE_INFINITY;
        downUntil.set(node.id, duration + 1);
        if (standby) downUntil.set(standby.id, fault.atSec + failover);
        if (standby && now + 1e-9 >= fault.atSec + failover) {
          const inbox = inboxes.get(node.id) ?? [];
          if (inbox.length > 0) {
            const moving = inbox.splice(0, inbox.length);
            for (const cohort of moving) {
              cohort.availableTick = tick;
              cohort.availableMicrostep = 0;
              enqueue(standby.id, cohort);
            }
          }
        }
      }
    }
    if (fault.kind === "worker-failure" && now + 1e-9 >= fault.atSec && now < fault.atSec + 6) {
      for (const node of graph.nodes) {
        if (node.type === "worker" || node.type === "agent-harness") downUntil.set(node.id, fault.atSec + 6);
      }
    }

    const remaining = new Map<string, number>();
    const tenantUsed = new Map<string, Map<string, number>>();
    for (const node of graph.nodes) {
      const available = tickCapacity(node, now, fault, downUntil.get(node.id) ?? 0);
      remaining.set(node.id, available);
      tenantUsed.set(node.id, new Map());
      const stat = nodeStats.get(node.id);
      if (stat) stat.capacity += available;
    }

    const arrivalBase =
      track === "frontend"
        ? (fault.kind === "event-flood" ? Math.max(workload.eventsPerSec, 5000) : workload.eventsPerSec) * TICK_SEC
        : track === "agentic"
          ? workload.agentRunsPerSec * TICK_SEC
          : workload.arrivalRps * TICK_SEC;
    const ingressShare = graph.ingressIds.length > 0 ? arrivalBase / graph.ingressIds.length : 0;
    for (const ingressId of graph.ingressIds) {
      const ingress = nodes.get(ingressId);
      if (!ingress || ingressShare <= 0) continue;
      const classes: Array<{ trafficClass: TrafficClass; amount: number }> =
        track === "frontend"
          ? [{ trafficClass: "event", amount: ingressShare }]
          : track === "agentic"
            ? [{ trafficClass: "agent", amount: ingressShare }]
            : [
                { trafficClass: "read", amount: ingressShare * workload.readRatio },
                { trafficClass: "write", amount: ingressShare * workload.writeRatio },
              ];
      for (const part of classes) {
        if (part.amount <= CONSERVATION_EPSILON) continue;
        const tenants = tenantShares(workload);
        let assigned = 0;
        tenants.forEach((tenant, tenantIndex) => {
          const amount = tenantIndex === tenants.length - 1 ? part.amount - assigned : part.amount * tenant.share;
          assigned += amount;
          if (amount <= CONSERVATION_EPSILON) return;
          causationSeq += 1;
          const causationId = `run-${causationSeq}`;
          origins.push({
            causationId,
            amount,
            completedAmount: 0,
            failedAmount: 0,
            accepted: false,
            completed: false,
            failed: false,
            child: false,
            parentCausationId: null,
            sliceId: null,
            expectedChildren: 0,
            finishedChildren: 0,
            failedChildren: 0,
            maxChildLatency: 0,
            latencyMs: 0,
            sawAsync: false,
            tenantId: tenant.tenantId,
            lightTenant: tenant.light,
          });
          tickIngress += amount;
          enqueue(ingressId, {
            causationId,
            parentCausationId: null,
            child: false,
            attempt: 0,
            trafficClass: part.trafficClass,
            tenantId: tenant.tenantId,
            amount,
            serviceMs: 0,
            queueWaitMs: 0,
            ingressTick: tick,
            hops: 0,
            availableTick: tick,
            availableMicrostep: 0,
            sawAsync: false,
            contextIds: [],
            budgetIds: [],
          });
          parcelsTick += 1;
        });
      }
    }

    for (let microstep = 0; microstep < MAX_HOPS; microstep += 1) {
      const waiting = graph.nodes.some((node) => (inboxes.get(node.id) ?? []).some(
        (cohort) => cohort.availableTick < tick || (cohort.availableTick === tick && cohort.availableMicrostep >= microstep),
      ));
      if (!waiting) break;
      const snapshots = new Map<string, Cohort[]>();
      for (const node of graph.nodes) {
        const eligible = (inboxes.get(node.id) ?? []).filter(
          (cohort) => cohort.availableTick < tick || (cohort.availableTick === tick && cohort.availableMicrostep <= microstep),
        );
        snapshots.set(node.id, eligible.map((cohort) => cloneCohort(cohort, cohort.amount)));
      }

      const servedByNode = new Map<string, Cohort[]>();
      const removedByNode = new Map<string, Map<string, number>>();
      const noteRemoval = (nodeId: string, causationId: string, amount: number) => {
        const removed = removedByNode.get(nodeId) ?? new Map<string, number>();
        removed.set(causationId, (removed.get(causationId) ?? 0) + amount);
        removedByNode.set(nodeId, removed);
      };

      const sharedDemand = new Map<string, Array<{ queueId: string; demand: number }>>();
      for (const queue of graph.nodes.filter((node) => node.mode === "compete")) {
        const demand = (snapshots.get(queue.id) ?? []).reduce((sum, cohort) => sum + cohort.amount, 0);
        for (const consumerId of queue.successorIds) {
          if (nodes.get(consumerId)?.type === "dead-letter-queue") continue;
          const list = sharedDemand.get(consumerId) ?? [];
          list.push({ queueId: queue.id, demand });
          sharedDemand.set(consumerId, list);
        }
      }
      const queueGrant = new Map<string, number>();
      for (const [consumerId, demands] of sharedDemand) {
        const inboxDemand = (snapshots.get(consumerId) ?? []).reduce((sum, cohort) => sum + cohort.amount, 0);
        const capacity = Math.max(0, (remaining.get(consumerId) ?? 0) - inboxDemand);
        const allocated = proportionalGrants(
          demands.map((item) => item.demand),
          capacity,
        );
        demands.forEach((item, index) => {
          const grant = allocated[index] ?? 0;
          queueGrant.set(`${item.queueId}->${consumerId}`, grant);
          grants.push({ producerId: item.queueId, resourceId: consumerId, demand: item.demand, grant, tick, microstep });
        });
      }

      for (const node of graph.nodes) {
        const snapshot = snapshots.get(node.id) ?? [];
        const stat = nodeStats.get(node.id);
        if (!stat) continue;
        const offered = snapshot.reduce((sum, cohort) => sum + cohort.amount, 0);
        stat.offered += offered;
        stat.queue = offered;
        queueDepthPeak = Math.max(queueDepthPeak, offered);

        if (node.mode === "compete") {
          for (const cohort of snapshot) {
            const origin = origins.find((item) => item.causationId === cohort.causationId);
            if (origin && !origin.child) origin.accepted = true;
          }
          const served: Cohort[] = [];
          let grantedTotal = 0;
          for (const consumerId of node.successorIds) {
            if (nodes.get(consumerId)?.type === "dead-letter-queue") continue;
            grantedTotal += queueGrant.get(`${node.id}->${consumerId}`) ?? 0;
          }
          const take = Math.min(offered, grantedTotal);
          if (offered > 0 && take > 0) {
            const shares = allocateService(snapshot, take, node, tenantUsed.get(node.id) ?? new Map());
            snapshot.forEach((cohort, index) => {
              const share = shares[index] ?? 0;
              if (share <= CONSERVATION_EPSILON) return;
              const moved = cloneCohort(cohort, share);
              moved.serviceMs += node.config.processingMs;
              noteRemoval(node.id, cohort.causationId, share);
              served.push(moved);
            });
          }
          stat.processed += take;
          servedByNode.set(node.id, served);
          continue;
        }

        let capacity = remaining.get(node.id) ?? 0;
        if (node.type === "read-replica" && snapshot.some((cohort) => cohort.trafficClass === "write")) {
          diagnostics.push({
            code: "WRITE_TO_REPLICA",
            message: "A write reached a read replica.",
            nodeId: node.id,
            edgeId: null,
          });
        }
        const limit =
          node.config.queueDepthLimit > 0
            ? node.config.queueDepthLimit
            : node.config.admissionControl
              ? Math.max(50, capacity * 8)
              : node.type === "message-queue" && node.config.queueDepthLimit === 0
                ? 250000
                : Number.POSITIVE_INFINITY;
        let admissible = snapshot;
        if (offered > limit) {
          const rejectAmount = offered - limit;
          let rejected = 0;
          const kept: Cohort[] = [];
          for (const cohort of snapshot) {
            if (rejected >= rejectAmount) {
              kept.push(cohort);
              continue;
            }
            const drop = Math.min(cohort.amount, rejectAmount - rejected);
            rejected += drop;
            markFailure(cohort);
            stat.errors += drop;
            noteRemoval(node.id, cohort.causationId, drop);
            if (drop < cohort.amount) kept.push(cloneCohort(cohort, cohort.amount - drop));
          }
          admissible = kept;
        }
        const admissibleAmount = admissible.reduce((sum, cohort) => sum + cohort.amount, 0);
        const serveAmount = Math.min(admissibleAmount, Math.max(0, capacity));
        const served: Cohort[] = [];
        let grantedAmount = 0;
        if (admissibleAmount > 0 && serveAmount > 0) {
          const shares = allocateService(admissible, serveAmount, node, tenantUsed.get(node.id) ?? new Map());
          grantedAmount = shares.reduce((sum, share) => sum + share, 0);
          admissible.forEach((cohort, index) => {
            const share = shares[index] ?? 0;
            if (share <= CONSERVATION_EPSILON) return;
            const moved = cloneCohort(cohort, share);
            noteRemoval(node.id, cohort.causationId, share);
            moved.serviceMs += node.config.processingMs;
            const failRoll = hashRoll(
              seed,
              `${moved.ingressTick}:${tick}:${moved.attempt}:${moved.trafficClass}:${moved.hops}:${stableNodeKey(graph, node)}`,
            );
            if (node.config.failureProbability > 0 && failRoll < node.config.failureProbability) {
              scheduleRetry(node, moved, tick, markFailure, enqueue, notes, (failed) => {
                const dlqId = node.successorIds.find((id) => nodes.get(id)?.type === "dead-letter-queue");
                if (!dlqId) {
                  markFailure(failed);
                  return;
                }
                deliver(node, dlqId, failed, tick, microstep);
              });
            } else {
              served.push(moved);
            }
          });
        }
        remaining.set(node.id, Math.max(0, capacity - grantedAmount));
        stat.processed += grantedAmount;
        stat.latencyMs = node.config.processingMs + (admissibleAmount > grantedAmount ? node.config.processingMs : 0);
        servedByNode.set(node.id, served);
        if ((node.type === "postgres" || node.type === "sharded-db" || node.type === "read-replica") && live.has(node.id)) {
          databaseDemand += grantedAmount;
        }
      }

      // Remove served and failed amounts from live inboxes, keep unserved eligible work.
      for (const node of graph.nodes) {
        const snapshot = snapshots.get(node.id) ?? [];
        const inbox = inboxes.get(node.id) ?? [];
        const rest = inbox.filter(
          (cohort) => !(cohort.availableTick < tick || (cohort.availableTick === tick && cohort.availableMicrostep <= microstep)),
        );
        const removed = removedByNode.get(node.id) ?? new Map<string, number>();
        for (const cohort of snapshot) {
          const pendingRemoval = removed.get(cohort.causationId) ?? 0;
          if (pendingRemoval >= cohort.amount - CONSERVATION_EPSILON) {
            removed.set(cohort.causationId, Math.max(0, pendingRemoval - cohort.amount));
            continue;
          }
          if (pendingRemoval > CONSERVATION_EPSILON) {
            rest.push(cloneCohort(cohort, cohort.amount - pendingRemoval));
            removed.set(cohort.causationId, 0);
          } else {
            rest.push(cohort);
          }
        }
        inboxes.set(node.id, rest);
      }

      for (const node of graph.nodes) {
        const served = servedByNode.get(node.id) ?? [];
        for (const cohort of served) {
          routeServed(node, cohort);
        }
      }

      function routeServed(node: CompiledNode, incoming: Cohort) {
        const cohort = governCohort(incoming, node, graph);
        const origin = origins.find((item) => item.causationId === cohort.causationId);
        if (cohort.sawAsync && origin) origin.sawAsync = true;
        if (node.mode === "reject") {
          markFailure(cohort);
          return;
        }
        if (node.type === "read-replica" && cohort.trafficClass === "write") {
          markFailure(cohort);
          return;
        }
        if (node.mode === "compete") {
          const consumerIds = node.successorIds.filter((id) => nodes.get(id)?.type !== "dead-letter-queue");
          const weights = consumerIds.map((id) => queueGrant.get(`${node.id}->${id}`) ?? 0);
          const weightSum = weights.reduce((sum, value) => sum + value, 0);
          if (weightSum <= CONSERVATION_EPSILON) return;
          consumerIds.forEach((consumerId, index) => {
            const share = cohort.amount * ((weights[index] ?? 0) / weightSum);
            if (share <= CONSERVATION_EPSILON) return;
            deliver(node, consumerId, cloneCohort(cohort, share), tick, microstep);
          });
          return;
        }
        if (node.mode === "cache" && (node.type === "redis-cache" || node.type === "cdn")) {
          if (cohort.trafficClass === "cache-hit" || cohort.trafficClass === "write") {
            markSuccess(cohort);
            return;
          }
          const hitRate = cohort.trafficClass === "cache-miss" ? 0 : effectiveHitRate(node, now, fault);
          const hit = cohort.amount * hitRate;
          const miss = cohort.amount - hit;
          if (cohort.trafficClass === "read") reads += cohort.amount;
          if (hit > CONSERVATION_EPSILON) markSuccess(cloneCohort(cohort, hit));
          const storeId = node.successorIds.find((id) => nodes.get(id)?.type !== "read-replica") ?? node.successorIds[0];
          if (miss > CONSERVATION_EPSILON && storeId) deliver(node, storeId, cloneCohort({ ...cohort, trafficClass: "cache-miss" }, miss), tick, microstep);
          else if (miss > CONSERVATION_EPSILON) markSuccess(cloneCohort(cohort, miss));
          return;
        }
        if (node.mode === "cache") {
          const cacheId = node.successorIds.find((id) => {
            const successor = nodes.get(id);
            return successor?.type === "redis-cache" || successor?.type === "cdn";
          });
          const storeId = node.successorIds.find((id) => id !== cacheId);
          if (cohort.trafficClass === "write" && storeId) {
            deliver(node, storeId, cohort, tick, microstep);
            return;
          }
          const cache = cacheId ? nodes.get(cacheId) : undefined;
          const hitRate = cache ? effectiveHitRate(cache, now, fault) : 0;
          if (cacheId) {
            const hit = cohort.amount * hitRate;
            const miss = cohort.amount - hit;
            if (hit > CONSERVATION_EPSILON) deliver(node, cacheId, cloneCohort({ ...cohort, trafficClass: "cache-hit" }, hit), tick, microstep);
            if (miss > CONSERVATION_EPSILON) deliver(node, cacheId, cloneCohort({ ...cohort, trafficClass: "cache-miss" }, miss), tick, microstep);
          } else if (storeId) {
            deliver(node, storeId, cohort, tick, microstep);
          }
          return;
        }
        if (node.mode === "primary") {
          const replicas = node.successorIds.filter((id) => nodes.get(id)?.type === "read-replica");
          const standbyId = node.successorIds.find((id) => nodes.get(id)?.type === "db-standby");
          const primaryDown = fault.kind === "primary-failure" && now + 1e-9 >= fault.atSec;
          const failoverAt = fault.atSec + (standbyId ? (nodes.get(standbyId)?.config.failoverSec || 8) : 0);
          if (cohort.trafficClass === "write") {
            if (primaryDown && standbyId && now + 1e-9 >= failoverAt) {
              deliver(node, standbyId, cohort, tick, microstep);
            } else if (primaryDown) {
              markFailure(cohort);
            } else {
              markSuccess(cohort);
            }
            return;
          }
          if (primaryDown && standbyId && now + 1e-9 >= failoverAt) {
            deliver(node, standbyId, cohort, tick, microstep);
            return;
          }
          if (primaryDown) {
            markFailure(cohort);
            return;
          }
          reads += cohort.amount;
          if (replicas.length === 0) {
            markSuccess(cohort);
            return;
          }
          const replicaWeight = replicas.reduce((sum, id) => sum + Math.max(0, nodes.get(id)?.config.readCapacity ?? 0), 0);
          const primaryWeight = Math.max(0, node.config.readCapacity);
          const total = primaryWeight + replicaWeight;
          const replicaShare = total > 0 ? cohort.amount * (replicaWeight / total) : 0;
          const primaryShare = cohort.amount - replicaShare;
          if (primaryShare > CONSERVATION_EPSILON) markSuccess(cloneCohort(cohort, primaryShare));
          replicas.forEach((replicaId) => {
            const weight = Math.max(0, nodes.get(replicaId)?.config.readCapacity ?? 0);
            const share = replicaWeight > 0 ? replicaShare * (weight / replicaWeight) : 0;
            if (share <= CONSERVATION_EPSILON) return;
            const lag = nodes.get(replicaId)?.config.replicationLagMs ?? 0;
            if (lag > 0) staleReads += share * Math.min(1, lag / 1000);
            deliver(node, replicaId, cloneCohort(cohort, share), tick, microstep);
          });
          return;
        }
        if (node.mode === "broadcast" || node.mode === "staged") {
          const childTargets = node.successorIds.filter((id) => nodes.get(id)?.type !== "dead-letter-queue");
          if (origin) {
            origin.accepted = true;
            origin.expectedChildren = childTargets.length;
          }
          const sliceId = `${cohort.causationId}:slice:${causationSeq}`;
          childTargets.forEach((successorId, index) => {
            causationSeq += 1;
            const childId = `${cohort.causationId}:child:${stableNodeKey(graph, node)}:${index}:${causationSeq}`;
            origins.push({
              causationId: childId,
              amount: cohort.amount,
              completedAmount: 0,
              failedAmount: 0,
              accepted: false,
              completed: false,
              failed: false,
              child: true,
              parentCausationId: cohort.causationId,
              sliceId,
              expectedChildren: 0,
              finishedChildren: 0,
              failedChildren: 0,
              maxChildLatency: 0,
              latencyMs: 0,
              sawAsync: cohort.sawAsync,
              tenantId: cohort.tenantId,
              lightTenant: origins.find((item) => item.causationId === cohort.causationId)?.lightTenant ?? false,
            });
            childIngress += cohort.amount;
            deliver(
              node,
              successorId,
              {
                ...cohort,
                causationId: childId,
                parentCausationId: cohort.causationId,
                child: true,
                amount: cohort.amount,
              },
              tick,
              microstep,
            );
          });
          return;
        }
        if (node.mode === "split") {
          const routeIds = node.successorIds.filter((id) => nodes.get(id)?.type !== "dead-letter-queue");
          const healthy = routeIds.filter((id) => (remaining.get(id) ?? 0) > CONSERVATION_EPSILON || node.type === "load-balancer");
          const targets = node.type === "model-router" ? healthy : routeIds;
          if (targets.length === 0) return;
          const share = cohort.amount / targets.length;
          for (const targetId of targets) deliver(node, targetId, cloneCohort(cohort, share), tick, microstep);
          return;
        }
        if (node.type === "dead-letter-queue") {
          markFailure(cohort);
          return;
        }
        if (track === "agentic" && node.type === "llm-provider") {
          let amount = cohort.amount;
          const budgets = pathBudgets(cohort);
          if (budgets.some((budget) => nodes.get(budget.id) == null)) {
            diagnostics.push({
              code: "UNMODELED_AGENT_PATH",
              message: "An agent run carried a budget identity that is not on the compiled graph.",
              nodeId: node.id,
              edgeId: null,
            });
            return;
          }
          if (budgets.length > 0 && tokensPerExecutedRun > 0) {
            const affordable = Math.min(
              amount,
              ...budgets.map((budget) => Math.max(0, budget.limit - (budgetUsed.get(budget.id) ?? 0)) / tokensPerExecutedRun),
            );
            if (affordable <= CONSERVATION_EPSILON) {
              budgetLimited = true;
              markFailure(cohort);
              return;
            }
            if (affordable + CONSERVATION_EPSILON < amount) {
              budgetLimited = true;
              markFailure(cloneCohort(cohort, amount - affordable));
              amount = affordable;
            }
          }
          const spent = amount * tokensPerExecutedRun;
          tokenConsumption += spent;
          for (const budget of budgets) budgetUsed.set(budget.id, (budgetUsed.get(budget.id) ?? 0) + spent);
          const executed = cloneCohort(cohort, amount);
          if (cohort.contextIds.some((id) => nodes.get(id)?.type !== "context-manager")) {
            diagnostics.push({
              code: "UNMODELED_AGENT_PATH",
              message: "An agent run carried a context identity that is not on the compiled graph.",
              nodeId: node.id,
              edgeId: null,
            });
            return;
          }
          if (usedContext > pathWindow(node, cohort)) {
            contextOverflows += amount;
            markFailure(executed);
            return;
          }
          markSuccess(executed);
          return;
        }
        if (node.mode === "dependency" || node.mode === "sink" || node.successorIds.filter((id) => nodes.get(id)?.type !== "dead-letter-queue").length === 0) {
          markSuccess(cohort);
          return;
        }
        if (node.mode === "ingress" || node.mode === "forward") {
          const routeIds = node.successorIds.filter((id) => nodes.get(id)?.type !== "dead-letter-queue");
          const targets =
            node.type === "browser-client"
              ? routeIds.filter((id) => {
                  const react = graph.nodes.find((item) => item.type === "react-app");
                  return react ? id === react.id || canReachNode(graph, id, react.id) : true;
                })
              : routeIds;
          if (targets.length === 0) {
            markFailure(cohort);
            notes.push("ORPHAN_PARCEL");
            return;
          }
          if (node.type === "message-queue" || node.type === "event-stream" || node.type === "pubsub") {
            if (origin) origin.accepted = true;
          }
          const share = cohort.amount / targets.length;
          for (const targetId of targets) {
            const edge = edgeBetween(graph, node.id, targetId);
            if (edge?.kind === "async" && origin && !origin.child) origin.accepted = true;
            deliver(node, targetId, cloneCohort(cohort, share), tick, microstep);
          }
          return;
        }
        markFailure(cohort);
      }

      const laterArrival = graph.nodes.some((node) => (inboxes.get(node.id) ?? []).some(
        (cohort) => cohort.availableTick === tick && cohort.availableMicrostep > microstep,
      ));
      const canServe = graph.nodes.some((node) => (remaining.get(node.id) ?? 0) > CONSERVATION_EPSILON && (inboxes.get(node.id) ?? []).some(
        (cohort) => cohort.availableTick < tick || (cohort.availableTick === tick && cohort.availableMicrostep <= microstep + 1),
      ));
      if (!laterArrival && !canServe) break;
    }

    if (parcelsTick > MAX_PARCELS_PER_TICK || parcelsRun > MAX_PARCELS_PER_RUN) {
      notes.push("parcel-cap-exceeded");
      for (const origin of origins) {
        const left = outstandingAmount(origin);
        if (left <= CONSERVATION_EPSILON) continue;
        origin.failedAmount += left;
        syncTerminal(origin);
      }
    }

    // Crash recovery for work sitting on a down worker.
    if (fault.kind === "worker-failure" && now >= fault.atSec && now < fault.atSec + 6) {
      for (const node of graph.nodes) {
        if (node.type !== "worker") continue;
        const inbox = inboxes.get(node.id) ?? [];
        if (inbox.length === 0) continue;
        const upstream = graph.edges.find((edge) => edge.target === node.id && nodes.get(edge.source)?.type === "message-queue");
        const queue = upstream ? nodes.get(upstream.source) : undefined;
        const moving = inbox.splice(0, inbox.length);
        for (const cohort of moving) {
          if (queue && queue.config.visibilityTimeoutSec > 0 && upstream) {
            cohort.availableTick = tick + 1;
            cohort.availableMicrostep = 0;
            enqueue(queue.id, cohort);
            redeliveredWork = 1;
          } else {
            markFailure(cohort);
            dataLoss += cohort.amount;
            const queueDlq = queue?.successorIds.find((id) => nodes.get(id)?.type === "dead-letter-queue");
            if (queueDlq) deliver(queue!, queueDlq, cohort, tick, 0);
          }
        }
      }
    }

    for (const node of graph.nodes) {
      const inbox = inboxes.get(node.id) ?? [];
      let leftover = 0;
      for (const cohort of inbox) {
        cohort.queueWaitMs += TICK_SEC * 1000;
        leftover += cohort.amount;
        const origin = origins.find((item) => item.causationId === cohort.causationId);
        if (origin) origin.latencyMs = Math.max(origin.latencyMs, cohort.serviceMs + cohort.queueWaitMs);
      }
      const stat = nodeStats.get(node.id);
      if (!stat) continue;
      stat.closingQueue = leftover;
      stat.queue = leftover;
    }
    for (const origin of origins) {
      if (!origin.parentCausationId) continue;
      const parent = origins.find((item) => item.causationId === origin.parentCausationId);
      if (parent) parent.latencyMs = Math.max(parent.latencyMs, origin.latencyMs);
    }

    const closing = ledgerOutstanding(origins, false);
    const successes = origins.filter((origin) => !origin.child).reduce((sum, origin) => sum + origin.completedAmount, 0) - successBefore;
    const failures = origins.filter((origin) => !origin.child).reduce((sum, origin) => sum + origin.failedAmount, 0) - failBefore;
    const error = Math.abs(opening + tickIngress - closing - successes - failures);
    conservation.maxAbsError = Math.max(conservation.maxAbsError, error);
    conservation.openingOutstanding = opening;
    conservation.ingress += tickIngress;
    conservation.closingOutstanding = closing;
    conservation.successes += successes;
    conservation.failures += failures;

    const childClosing = ledgerOutstanding(origins, true);
    const childSuccesses = origins.filter((origin) => origin.child).reduce((sum, origin) => sum + origin.completedAmount, 0) - childSuccessBefore;
    const childFailures = origins.filter((origin) => origin.child).reduce((sum, origin) => sum + origin.failedAmount, 0) - childFailBefore;
    const childError = Math.abs(childOpening + childIngress - childClosing - childSuccesses - childFailures);
    conservation.childMaxAbsError = Math.max(conservation.childMaxAbsError, childError);
    conservation.childIngress += childIngress;
    conservation.childClosingOutstanding = childClosing;
    conservation.childSuccesses += childSuccesses;
    conservation.childFailures += childFailures;

    const completedNow = origins.filter((origin) => !origin.child).reduce((sum, origin) => sum + origin.completedAmount, 0);
    const failedNow = origins.filter((origin) => !origin.child).reduce((sum, origin) => sum + origin.failedAmount, 0);
    const pendingNow = ledgerOutstanding(origins, false);
    const samples = [
      ...cohortLatencies.map((sample) => sample.latencyMs),
      ...origins.filter((origin) => !origin.child && outstandingAmount(origin) > CONSERVATION_EPSILON).map((origin) => origin.latencyMs),
    ].sort((a, b) => a - b);
    timeline.push({
      t: Number(((tick + 1) * TICK_SEC).toFixed(1)),
      throughput: successes / TICK_SEC,
      p95Ms: samples.length > 0 ? samples[Math.min(samples.length - 1, Math.ceil(samples.length * 0.95) - 1)] ?? 0 : 0,
      errorRate: completedNow + failedNow + pendingNow > 0 ? failedNow / (completedNow + failedNow + pendingNow) : 0,
      queueDepth: [...inboxes.values()].reduce((sum, inbox) => sum + inbox.reduce((inner, cohort) => inner + cohort.amount, 0), 0),
      utilization: 0,
    });
  }

  return {
    diagnostics,
    conservation,
    grants,
    cohortLatencies,
    origins,
    nodeStats,
    timeline,
    dataLoss,
    tokenConsumption,
    contextOverflows,
    budgetLimited,
    lightIngress: origins.filter((origin) => !origin.child && origin.lightTenant).reduce((sum, origin) => sum + origin.amount, 0),
    lightCompleted: origins.filter((origin) => !origin.child && origin.lightTenant).reduce((sum, origin) => sum + origin.completedAmount, 0),
    redeliveredWork,
    databaseDemand,
    reads,
    staleReads,
    queueDepthPeak,
    notes: [...new Set(notes)],
    durationSec: duration,
  };
}

function canReachNode(graph: CompiledGraph, start: string, goal: string): boolean {
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) break;
    if (id === goal) return true;
    for (const edge of graph.edges) {
      if (edge.source === id && !seen.has(edge.target)) {
        seen.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  return false;
}

function scheduleRetry(
  node: CompiledNode,
  cohort: Cohort,
  tick: number,
  markFailure: (cohort: Cohort) => void,
  enqueue: (nodeId: string, cohort: Cohort) => void,
  notes: string[],
  onExhausted: (cohort: Cohort) => void,
) {
  const policy = node.config.retryPolicy;
  const maxRetries = policy === "none" ? 0 : node.config.maxRetries;
  if (cohort.attempt >= maxRetries) {
    onExhausted(cohort);
    notes.push("retry-exhausted");
    return;
  }
  void markFailure;
  const next = cloneCohort(cohort, cohort.amount);
  next.attempt += 1;
  const delay = policy === "exponential" ? Math.min(8, 2 ** next.attempt) : 1;
  next.availableTick = tick + delay;
  next.availableMicrostep = 0;
  enqueue(node.id, next);
}
