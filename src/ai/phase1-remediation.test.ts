import { describe, expect, it } from "vitest";
import { applyCommand } from "../domain/commands";
import { emptyArchitecture } from "../domain/architecture";
import type { Architecture, ComponentType } from "../domain/types";
import { getScenario } from "../scenarios/catalog";
import { runSimulation } from "../simulation/engine";
import { evaluateScenarioTest } from "../grading/evaluate";
import { resultIsStale, selectPublicResultsForGrade } from "../grading/grade-results";
import { evidenceIdentity } from "../ui/workspace-evidence";
import {
  createCandidateAuthorization,
  planCandidateMutation,
  planCandidateSimulation,
} from "./authorization";
import {
  createToolSession,
  executeToolBatch,
  type ToolSession,
} from "./tool-executor";

function graph(nodes: Array<{ type: ComponentType; label?: string; position?: { x: number; y: number } }>, pairs: Array<[number, number]>): Architecture {
  let architecture = emptyArchitecture();
  const ids: string[] = [];
  for (const node of nodes) {
    const added = applyCommand(architecture, {
      type: "add_component",
      componentType: node.type,
      label: node.label,
      position: node.position,
    });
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

function scenarioSession(mode: ToolSession["mode"] = "tutor", architecture = emptyArchitecture()): ToolSession {
  const scenario = getScenario("document-processing");
  if (!scenario) throw new Error("missing scenario");
  return {
    ...createToolSession({
      attemptId: "attempt-1",
      mode,
      interviewLocked: mode === "interview",
      reviewUnlocked: false,
      architecture,
      scenario,
      seed: 3,
    }),
    activeRequestId: "req-1",
    cancelledRequestIds: [],
  };
}

function binding(session: ToolSession, requestId = "req-1") {
  return {
    attemptId: session.attemptId,
    mode: session.mode,
    interviewLocked: session.interviewLocked,
    reviewUnlocked: session.reviewUnlocked,
    stateGeneration: session.stateGeneration,
    requestId,
    cancelled: false,
    requestEpoch: session.requestEpoch,
  };
}

function addQueueCall() {
  return [{ name: "add_component" as const, args: { componentType: "message-queue" as const } }];
}

function addQueueAuth(session: ToolSession) {
  return createCandidateAuthorization({
    attemptId: session.attemptId!,
    stateGeneration: session.stateGeneration,
    source: "candidate-command",
    mode: session.mode,
    operations: [{ tool: "add_component", targets: [], parameters: { componentType: "message-queue" } }],
  });
}

describe("Phase 1 remediation", () => {
  it("rejects execution when the authoritative session has no active request", () => {
    const session = { ...scenarioSession(), activeRequestId: null };
    const result = executeToolBatch(session, {
      caller: "model",
      binding: binding(session, "req-1"),
      authorization: addQueueAuth(session),
      calls: addQueueCall(),
      activeRequestId: "req-1",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("stale-request");
    expect(result.session.architecture.nodes).toHaveLength(0);
  });

  it("rejects a completed request whose captured binding still looks active", () => {
    const live = scenarioSession();
    const captured = binding(live, "req-1");
    const authorization = addQueueAuth(live);
    const completed = { ...live, activeRequestId: null };
    const result = executeToolBatch(completed, {
      caller: "offline",
      binding: captured,
      authorization,
      calls: addQueueCall(),
      activeRequestId: "req-1",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("stale-request");
    expect(result.session.architecture.nodes).toHaveLength(0);
  });

  it("rejects a cancelled request when only the session records the cancellation", () => {
    const live = scenarioSession();
    const cancelled = { ...live, cancelledRequestIds: ["req-1"] };
    const result = executeToolBatch(cancelled, {
      caller: "model",
      binding: binding(cancelled, "req-1"),
      authorization: addQueueAuth(cancelled),
      calls: addQueueCall(),
      activeRequestId: "req-1",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("cancelled");
    expect(result.session.architecture.nodes).toHaveLength(0);
  });

  it("still rejects generation, epoch, and attempt mismatches on an active request", () => {
    const session = scenarioSession();
    const authorization = addQueueAuth(session);

    const generation = executeToolBatch(session, {
      caller: "model",
      binding: { ...binding(session), stateGeneration: session.stateGeneration + 1 },
      authorization,
      calls: addQueueCall(),
      activeRequestId: "req-1",
    });
    expect(generation.ok).toBe(false);
    if (!generation.ok) expect(generation.code).toBe("stale-request");

    const epoch = executeToolBatch(session, {
      caller: "model",
      binding: { ...binding(session), requestEpoch: session.requestEpoch + 1 },
      authorization,
      calls: addQueueCall(),
      activeRequestId: "req-1",
    });
    expect(epoch.ok).toBe(false);
    if (!epoch.ok) expect(epoch.code).toBe("stale-request");

    const attempt = executeToolBatch(session, {
      caller: "model",
      binding: { ...binding(session), attemptId: "attempt-other" },
      authorization,
      calls: addQueueCall(),
      activeRequestId: "req-1",
    });
    expect(attempt.ok).toBe(false);
    if (!attempt.ok) expect(attempt.code).toBe("stale-request");
    expect(session.architecture.nodes).toHaveLength(0);
  });

  it("clarifies interrogative, negated, unnamed, and duplicate mutation requests", () => {
    const workerGraph = graph(
      [
        { type: "client" },
        { type: "message-queue" },
        { type: "worker" },
      ],
      [[0, 1], [1, 2]],
    );
    const worker = workerGraph.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");

    expect(planCandidateMutation("Should I set 4 replicas?", workerGraph, "interview").kind).toBe("clarify");
    expect(planCandidateMutation("Don't set 4 replicas on Background worker", workerGraph, "interview").kind).toBe("clarify");
    expect(planCandidateMutation("set 4 replicas", workerGraph, "interview").kind).toBe("clarify");
    expect(workerGraph.nodes.find((node) => node.id === worker.id)?.config.replicas).toBe(worker.config.replicas);

    const duplicates = graph(
      [
        { type: "worker", label: "Shared worker" },
        { type: "worker", label: "Shared worker" },
      ],
      [],
    );
    expect(planCandidateMutation("Set 4 replicas on Shared worker", duplicates, "tutor").kind).toBe("clarify");

    const exact = planCandidateMutation("Set 4 replicas on Background worker", workerGraph, "interview");
    expect(exact.kind).toBe("mutate");
    if (exact.kind !== "mutate") throw new Error("expected mutation");
    expect(exact.calls[0]).toMatchObject({ name: "update_component", args: { nodeId: worker.id, replicas: 4 } });

    const added = planCandidateMutation("add a queue", emptyArchitecture(), "interview");
    expect(added.kind).toBe("mutate");
  });

  it("uses the named connection direction and clarifies a directionless connect", () => {
    const architecture = graph(
      [
        { type: "message-queue" },
        { type: "worker" },
      ],
      [],
    );
    const queue = architecture.nodes.find((node) => node.type === "message-queue");
    const worker = architecture.nodes.find((node) => node.type === "worker");
    if (!queue || !worker) throw new Error("nodes");

    const forward = planCandidateMutation("Connect Message queue to Background worker", architecture, "interview");
    expect(forward.kind).toBe("mutate");
    if (forward.kind !== "mutate") throw new Error("forward");
    expect(forward.calls[0]).toMatchObject({
      name: "connect_components",
      args: { sourceId: queue.id, targetId: worker.id },
    });

    const reverse = planCandidateMutation("Connect Background worker to Message queue", architecture, "interview");
    expect(reverse.kind).toBe("mutate");
    if (reverse.kind !== "mutate") throw new Error("reverse");
    expect(reverse.calls[0]).toMatchObject({
      name: "connect_components",
      args: { sourceId: worker.id, targetId: queue.id },
    });

    expect(planCandidateMutation("Connect Message queue and Background worker", architecture, "interview").kind).toBe("clarify");
    expect(planCandidateMutation("Should I connect Message queue to Background worker?", architecture, "interview").kind).toBe("clarify");
  });

  it("runs only an exact positive simulation request and clarifies the rest", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("missing scenario");

    const exact = planCandidateSimulation("Run the Normal load test", scenario);
    expect(exact.kind).toBe("run");
    if (exact.kind !== "run") throw new Error("run");
    expect(exact.testId).toBe("dp-normal");

    expect(planCandidateSimulation("don't run Normal load", scenario).kind).toBe("clarify");
    expect(planCandidateSimulation("Should I run Normal load?", scenario).kind).toBe("clarify");
    expect(planCandidateSimulation("run a simulation", scenario).kind).toBe("clarify");
  });

  it("rejects a simulation authorization whose mode does not match the session", () => {
    const session = scenarioSession("interview");
    const authorization = createCandidateAuthorization({
      attemptId: session.attemptId!,
      stateGeneration: session.stateGeneration,
      source: "candidate-command",
      mode: "tutor",
      operations: [{ tool: "run_simulation", targets: [], parameters: { testId: "dp-normal" } }],
    });
    const result = executeToolBatch(session, {
      caller: "model",
      binding: binding(session),
      authorization,
      calls: [{ name: "run_simulation", args: { testId: "dp-normal" } }],
      activeRequestId: "req-1",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("unauthorized");
    expect(result.session.results).toHaveLength(0);

    const matched = createCandidateAuthorization({
      ...authorization,
      mode: session.mode,
    });
    const ran = executeToolBatch(session, {
      caller: "model",
      binding: binding(session),
      authorization: matched,
      calls: [{ name: "run_simulation", args: { testId: "dp-normal" } }],
      activeRequestId: "req-1",
    });
    expect(ran.ok).toBe(true);
  });

  it("changes snapshot identity when canvas positions move and grade submission reruns the stale result", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("missing scenario");
    const architecture = graph(
      [
        { type: "client", position: { x: 0, y: 40 } },
        { type: "api-gateway", label: "api", position: { x: 100, y: 40 } },
        { type: "worker", label: "worker", position: { x: 220, y: 40 } },
        { type: "postgres", position: { x: 360, y: 40 } },
      ],
      [[0, 1], [1, 2], [2, 3]],
    );
    const api = architecture.nodes.find((node) => node.label === "api");
    const worker = architecture.nodes.find((node) => node.label === "worker");
    if (!api || !worker) throw new Error("nodes");

    const tuned = applyCommand(architecture, {
      type: "update_component",
      nodeId: api.id,
      config: { replicas: 1, capacityPerReplica: 40, maxConcurrency: 40, processingMs: 20 },
    });
    if (!tuned.ok) throw new Error(tuned.error);
    const limited = applyCommand(tuned.architecture, {
      type: "update_component",
      nodeId: worker.id,
      config: { replicas: 1, capacityPerReplica: 15, maxConcurrency: 15, processingMs: 40 },
    });
    if (!limited.ok) throw new Error(limited.error);

    const moved = {
      ...limited.architecture,
      nodes: limited.architecture.nodes.map((node) => {
        if (node.id === api.id) return { ...node, position: { x: 360, y: 40 } };
        if (node.id === worker.id) return { ...node, position: { x: 100, y: 40 } };
        return node;
      }),
    };

    const test = scenario.publicTests.find((item) => item.id === "dp-normal");
    if (!test) throw new Error("normal");
    const workload = { ...scenario.baseWorkload, ...test.workload, arrivalRps: 80, durationSec: 8 };
    const before = runSimulation({ architecture: limited.architecture, workload, fault: test.fault, seed: 3, track: scenario.track });
    const after = runSimulation({ architecture: moved, workload, fault: test.fault, seed: 3, track: scenario.track });
    expect(after.p95Ms).not.toBe(before.p95Ms);

    expect(evidenceIdentity(moved, test.id, 3, scenario.id)).not.toBe(evidenceIdentity(limited.architecture, test.id, 3, scenario.id));
    const reordered = { ...limited.architecture, nodes: [...limited.architecture.nodes].reverse() };
    expect(evidenceIdentity(reordered, test.id, 3, scenario.id)).not.toBe(evidenceIdentity(limited.architecture, test.id, 3, scenario.id));

    const bound = evaluateScenarioTest(scenario, limited.architecture, test, 3);
    const staleContext = {
      scenarioId: scenario.id,
      seed: 3,
      architecture: moved,
      scenario,
      evidenceKeys: {
        [test.id]: evidenceIdentity(limited.architecture, test.id, 3, scenario.id),
      },
    };
    expect(resultIsStale(bound, staleContext)).toBe(true);

    const graded = selectPublicResultsForGrade(staleContext, scenario, [bound]);
    const rerun = graded.find((result) => result.testId === "dp-normal");
    expect(rerun).not.toBe(bound);
    expect(resultIsStale(rerun!, { ...staleContext, evidenceKeys: {} })).toBe(false);
    expect(rerun?.simulation?.p95Ms).toBe(evaluateScenarioTest(scenario, moved, test, 3).simulation?.p95Ms);
  });

  it("binds effective scenario workload and track into test identity", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("missing scenario");
    const test = scenario.publicTests[0]!;
    const architecture = graph([{ type: "client", position: { x: 0, y: 40 } }], []);
    const bound = evaluateScenarioTest(scenario, architecture, test, 3);
    const savedKey = evidenceIdentity(architecture, test.id, 3, scenario.id);
    expect(resultIsStale(bound, {
      scenarioId: scenario.id,
      seed: 3,
      architecture,
      scenario,
      evidenceKeys: { [test.id]: savedKey },
    })).toBe(false);

    const workloadChanged = {
      ...scenario,
      baseWorkload: { ...scenario.baseWorkload, arrivalRps: scenario.baseWorkload.arrivalRps + 40 },
    };
    expect(evidenceIdentity(architecture, test.id, 3, workloadChanged.id)).toBe(savedKey);
    expect(resultIsStale(bound, {
      scenarioId: scenario.id,
      seed: 3,
      architecture,
      scenario: workloadChanged,
      evidenceKeys: { [test.id]: savedKey },
    })).toBe(false);

    const trackChanged = { ...scenario, track: "agentic" as const };
    expect(evidenceIdentity(architecture, test.id, 3, trackChanged.id)).toBe(savedKey);

    const moved = {
      ...architecture,
      nodes: architecture.nodes.map((node) => ({ ...node, position: { x: node.position.x + 10, y: node.position.y } })),
    };
    expect(resultIsStale(bound, {
      scenarioId: scenario.id,
      seed: 3,
      architecture: moved,
      scenario,
      evidenceKeys: { [test.id]: savedKey },
    })).toBe(true);

    const graded = selectPublicResultsForGrade({
      scenarioId: scenario.id,
      seed: 3,
      architecture: moved,
      scenario,
      evidenceKeys: { [test.id]: savedKey },
    }, scenario, [bound]);
    expect(graded[0]?.seed).toBe(3);
    expect(graded[0]).not.toBe(bound);
    expect(resultIsStale(graded[0]!, {
      scenarioId: scenario.id,
      seed: 3,
      architecture: moved,
      scenario,
    })).toBe(false);
  });
});
