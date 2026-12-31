import { applyCommand } from "../domain/commands";
import { emptyArchitecture } from "../domain/architecture";
import type { Architecture, ComponentConfig, ComponentType } from "../domain/types";
import type { Track } from "../domain/types";
import type { FaultInjection, SimulationInput, Workload } from "./types";
import { runSimulation } from "./engine";

export function buildGraph(
  nodes: Array<{ key: string; type: ComponentType; config?: Partial<ComponentConfig> }>,
  edges: Array<[string, string, ("sync" | "async")?]>,
): Architecture {
  let architecture = emptyArchitecture();
  const ids = new Map<string, string>();
  for (const node of nodes) {
    const added = applyCommand(architecture, { type: "add_component", componentType: node.type, label: node.key });
    if (!added.ok || !added.createdId) throw new Error(added.error);
    architecture = added.architecture;
    ids.set(node.key, added.createdId);
    if (node.config) {
      const updated = applyCommand(architecture, { type: "update_component", nodeId: added.createdId, config: node.config });
      if (!updated.ok) throw new Error(updated.error);
      architecture = updated.architecture;
    }
  }
  for (const [source, target, kind] of edges) {
    const sourceId = ids.get(source);
    const targetId = ids.get(target);
    if (!sourceId || !targetId) throw new Error("Missing node in test graph");
    const connected = applyCommand(architecture, { type: "connect_components", sourceId, targetId, kind: kind ?? "sync" });
    if (!connected.ok) throw new Error(connected.error);
    architecture = connected.architecture;
  }
  return architecture;
}

export function workload(partial: Partial<Workload> = {}): Workload {
  return {
    name: "test",
    arrivalRps: 200,
    readRatio: 0.8,
    writeRatio: 0.2,
    tenants: 4,
    heavyTenantShare: 0.4,
    agentRunsPerSec: 2,
    tokensPerRun: 1500,
    eventsPerSec: 20,
    durationSec: 12,
    ...partial,
  };
}

export function simulate(
  architecture: Architecture,
  options: { workload?: Partial<Workload>; fault?: Partial<FaultInjection>; seed?: number; track?: Track } = {},
) {
  const input: SimulationInput = {
    architecture,
    workload: workload(options.workload),
    fault: { kind: "none", atSec: 4, ...options.fault },
    seed: options.seed ?? 7,
    track: options.track ?? "distributed",
  };
  return runSimulation(input);
}
