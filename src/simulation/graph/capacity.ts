import type { CompiledNode } from "./types";
import type { FaultInjection } from "../types";
import { TICK_SEC } from "./types";

export function nodeCapacityPerSec(
  node: CompiledNode,
  now: number,
  fault: FaultInjection,
  downUntil: number,
): number {
  if (now < downUntil) return 0;
  if (fault.kind === "az-outage" && now >= fault.atSec && node.config.availabilityZone === (fault.zone ?? "az-a")) {
    if (node.config.replicas <= 1) return 0;
  }
  if (node.type === "db-standby" && (fault.kind !== "primary-failure" || now < downUntil)) return 0;
  if (node.type === "db-standby") {
    const write = node.config.writeCapacity > 0 ? node.config.writeCapacity : node.config.capacityPerReplica;
    return Math.max(1, write * Math.max(1, node.config.replicas));
  }
  const replicas = Math.max(0, node.config.replicas);
  if (node.type === "postgres" || node.type === "sharded-db" || node.type === "vector-db" || node.type === "memory-store") {
    const poolLimited =
      node.config.connectionPool > 0
        ? Math.min(node.config.readCapacity + node.config.writeCapacity, node.config.connectionPool * 40)
        : node.config.readCapacity + node.config.writeCapacity;
    const shardPenalty = node.type === "sharded-db" ? Math.max(0.25, 1 - node.config.hotKeyShare * 0.6) : 1;
    const hot = fault.kind === "hot-partition" && now >= fault.atSec ? 0.35 : 1;
    return Math.max(1, poolLimited * replicas * shardPenalty * hot);
  }
  if (node.type === "read-replica") return Math.max(0, node.config.readCapacity * Math.max(1, replicas));
  if (node.type === "llm-provider") {
    const rpmCap = node.config.requestsPerMinute / 60;
    const concurrencyCap = node.config.maxConcurrency / Math.max(0.05, node.config.processingMs / 1000);
    let capacity = Math.max(0.1, Math.min(rpmCap, concurrencyCap) * Math.max(1, replicas));
    if (fault.kind === "provider-outage" && now >= fault.atSec) capacity *= 0.05;
    if (fault.kind === "provider-throttle" && now >= fault.atSec) capacity *= 0.35;
    return capacity;
  }
  if (node.type === "redis-cache" || node.type === "cdn") {
    if (fault.kind === "cache-failure" && now >= fault.atSec) return Math.max(1, node.config.capacityPerReplica * 0.05);
    return Math.max(1, node.config.capacityPerReplica * Math.max(1, replicas));
  }
  const base = node.config.capacityPerReplica * Math.max(replicas, 1);
  const concurrencyCap =
    node.config.maxConcurrency > 0 ? node.config.maxConcurrency / Math.max(0.01, node.config.processingMs / 1000) : base;
  return Math.max(0.1, Math.min(base, concurrencyCap || base));
}

export function tickCapacity(node: CompiledNode, now: number, fault: FaultInjection, downUntil: number): number {
  return nodeCapacityPerSec(node, now, fault, downUntil) * TICK_SEC;
}

export function effectiveHitRate(node: CompiledNode, now: number, fault: FaultInjection): number {
  if (fault.kind === "cache-failure" && now >= fault.atSec && (node.type === "redis-cache" || node.type === "cdn")) return 0;
  if (node.config.cacheHitRate <= 0) return 0;
  const ttl = Math.max(1, node.config.cacheTtlSec);
  const warmed = now >= ttl * 0.25;
  const ageFactor = now < ttl ? (warmed ? 1 : now / Math.max(1, ttl * 0.25)) : 0.55;
  let hit = node.config.cacheHitRate * Math.min(1, ageFactor);
  if (node.config.hotKeyShare > 0.5) hit *= 0.92;
  if (!warmed && !node.config.stampedeProtection) hit *= 0.7;
  return Math.max(0, Math.min(0.98, hit));
}

export function proportionalGrants(demands: number[], capacity: number): number[] {
  const total = demands.reduce((sum, demand) => sum + demand, 0);
  if (total <= capacity || total <= 0) return demands.map((demand) => Math.max(0, demand));
  return demands.map((demand) => (capacity * Math.max(0, demand)) / total);
}
