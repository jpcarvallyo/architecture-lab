import { describe, expect, it } from "vitest";
import { emptyArchitecture } from "./architecture";
import { applyCommand } from "./commands";
import { compareSimulations } from "../simulation/engine";
import { buildGraph, simulate } from "../simulation/test-graph";

describe("architecture commands and comparison", () => {
  it("adds, connects, updates, and rejects an invalid property", () => {
    let architecture = emptyArchitecture();
    const client = applyCommand(architecture, { type: "add_component", componentType: "client" });
    expect(client.ok).toBe(true);
    architecture = client.architecture;
    const api = applyCommand(architecture, { type: "add_component", componentType: "api-gateway" });
    architecture = api.architecture;
    const linked = applyCommand(architecture, {
      type: "connect_components",
      sourceId: client.createdId!,
      targetId: api.createdId!,
    });
    expect(linked.ok).toBe(true);
    architecture = linked.architecture;
    const updated = applyCommand(architecture, {
      type: "update_component",
      nodeId: api.createdId!,
      config: { replicas: 3 },
    });
    expect(updated.ok).toBe(true);
    const rejected = applyCommand(updated.architecture, {
      type: "update_component",
      nodeId: client.createdId!,
      config: { cacheHitRate: 0.5 },
    });
    expect(rejected.ok).toBe(false);
  });

  it("compares two simulation revisions", () => {
    const small = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { replicas: 1, capacityPerReplica: 40, maxConcurrency: 40 } },
      ],
      [["client", "api"]],
    );
    const large = buildGraph(
      [
        { key: "client", type: "client" },
        { key: "api", type: "app-server", config: { replicas: 4, capacityPerReplica: 40, maxConcurrency: 160 } },
      ],
      [["client", "api"]],
    );
    const before = simulate(small, { workload: { arrivalRps: 120 } });
    const after = simulate(large, { workload: { arrivalRps: 120 } });
    const delta = compareSimulations(before, after);
    expect(delta.throughputDelta).toBeGreaterThan(0);
  });
});
