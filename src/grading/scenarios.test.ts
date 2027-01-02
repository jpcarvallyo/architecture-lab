import { describe, expect, it } from "vitest";
import { applyCommand } from "../domain/commands";
import { emptyArchitecture } from "../domain/architecture";
import type { Architecture, ComponentType } from "../domain/types";
import { getScenario } from "../scenarios/catalog";
import { evaluateScenarioTest } from "./evaluate";
import { gradeAttempt } from "./grade";

function graph(nodes: ComponentType[], pairs: Array<[number, number]>): Architecture {
  let architecture = emptyArchitecture();
  const ids: string[] = [];
  for (const type of nodes) {
    const added = applyCommand(architecture, { type: "add_component", componentType: type });
    if (!added.ok || !added.createdId) throw new Error(added.error);
    architecture = added.architecture;
    ids.push(added.createdId);
  }
  for (const [source, target] of pairs) {
    const connected = applyCommand(architecture, {
      type: "connect_components",
      sourceId: ids[source]!,
      targetId: ids[target]!,
      kind: "async",
    });
    if (!connected.ok) throw new Error(connected.error);
    architecture = connected.architecture;
  }
  return architecture;
}

describe("scenario evaluation", () => {
  it("fails document peak load with too few workers and passes after scaling", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("missing scenario");
    let weak = graph(
      ["client", "api-gateway", "message-queue", "worker", "postgres"],
      [[0, 1], [1, 2], [2, 3], [3, 4]],
    );
    const worker = weak.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");
    const scaledWeak = applyCommand(weak, { type: "update_component", nodeId: worker.id, config: { replicas: 2, capacityPerReplica: 200, maxConcurrency: 400 } });
    if (!scaledWeak.ok) throw new Error(scaledWeak.error);
    weak = scaledWeak.architecture;
    const peak = scenario.publicTests.find((test) => test.id === "dp-peak");
    if (!peak) throw new Error("peak");
    const failed = evaluateScenarioTest(scenario, weak, peak, 3);
    expect(failed.passed).toBe(false);

    const strongWorker = weak.nodes.find((node) => node.type === "worker");
    if (!strongWorker) throw new Error("worker");
    const scaled = applyCommand(weak, { type: "update_component", nodeId: strongWorker.id, config: { replicas: 12, capacityPerReplica: 200, maxConcurrency: 2400 } });
    if (!scaled.ok) throw new Error(scaled.error);
    const passed = evaluateScenarioTest(scenario, scaled.architecture, peak, 3);
    expect(passed.passed).toBe(true);
  });

  it("fails campaign crash-after-publish without reconciliation and passes with durable protections", () => {
    const scenario = getScenario("campaign-generation");
    if (!scenario) throw new Error("missing scenario");
    const test = scenario.publicTests.find((item) => item.id === "cg-f2");
    if (!test) throw new Error("missing f2");
    const bare = graph(["client", "agent-harness", "tool-execution"], [[0, 1], [1, 2]]);
    expect(evaluateScenarioTest(scenario, bare, test, 4).passed).toBe(false);

    let safe = graph(
      ["client", "message-queue", "workflow-engine", "checkpoint-store", "idempotency-store", "approval-gate", "rbac-service", "tool-execution"],
      [[0, 1], [1, 2], [2, 3], [2, 5], [5, 6], [6, 7], [7, 4]],
    );
    const rbac = safe.nodes.find((node) => node.type === "rbac-service");
    if (!rbac) throw new Error("rbac");
    safe = { ...safe, nodes: safe.nodes.map((node) => (node.id === rbac.id ? { ...node, tenantScope: "tenant-north" } : node)) };
    expect(evaluateScenarioTest(scenario, safe, test, 4).passed).toBe(true);
  });

  it("grades a submitted attempt and keeps hidden results separate until grading", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("missing scenario");
    const architecture = graph(["client", "worker"], [[0, 1]]);
    const report = gradeAttempt({
      scenario,
      architecture,
      justification: {
        requirements: "Uploads must be accepted and processed without losing documents.",
        constraints: "Workers have finite capacity and the database is a write bottleneck.",
        choices: "I started with a worker and a database, which is not enough.",
        alternatives: "A queue and a standby were alternatives I had not finished.",
        tradeoffs: "I accepted incomplete durability in this draft.",
        evidence: "The peak test has not been satisfied by this graph.",
        reconsider: "I would reconsider if queue delay stayed high after scaling.",
        unresolved: "Failover and retries are still unresolved.",
      },
      publicResults: [],
      userMutations: 4,
      assistantMutations: 0,
      seed: 3,
      assistance: "independent",
      mode: "interview",
    });
    expect(report.assistanceNote).toMatch(/independent assessment/);
    expect(report.hiddenResults.length).toBe(scenario.hiddenTests.length);
    expect(report.overall).toBeGreaterThanOrEqual(0);
    expect(report.disclaimer).toMatch(/not a hiring prediction/);
  });
});
