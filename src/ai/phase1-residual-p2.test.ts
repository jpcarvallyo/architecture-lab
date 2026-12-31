import { describe, expect, it } from "vitest";
import { applyCommand } from "../domain/commands";
import { emptyArchitecture } from "../domain/architecture";
import type { Architecture, ComponentType } from "../domain/types";
import { getScenario } from "../scenarios/catalog";
import {
  createCandidateAuthorization,
  planCandidateMutation,
  planCandidateSimulation,
} from "./authorization";
import { createToolSession, executeToolBatch, type ToolSession } from "./tool-executor";

function graph(nodes: ComponentType[]): Architecture {
  let architecture = emptyArchitecture();
  for (const type of nodes) {
    const added = applyCommand(architecture, { type: "add_component", componentType: type });
    if (!added.ok || !added.createdId) throw new Error(added.error);
    architecture = added.architecture;
  }
  return architecture;
}

function sessionFor(architecture: Architecture, mode: ToolSession["mode"] = "interview"): ToolSession {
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
  };
}

function binding(session: ToolSession) {
  return {
    attemptId: session.attemptId,
    mode: session.mode,
    interviewLocked: session.interviewLocked,
    reviewUnlocked: session.reviewUnlocked,
    stateGeneration: session.stateGeneration,
    requestId: "req-1",
    cancelled: false,
    requestEpoch: session.requestEpoch,
  };
}

describe("residual P2 candidate intent", () => {
  it("clarifies alternative, conditional, and compound instructions without mutating or running", () => {
    const architecture = graph(["client", "message-queue", "worker"]);
    const session = sessionFor(architecture);
    const worker = architecture.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");
    const scenario = session.scenario!;

    const alternativeAdd = planCandidateMutation("Add a queue or a worker.", architecture, "interview");
    expect(alternativeAdd.kind).toBe("clarify");

    const alternativeReplicas = planCandidateMutation("Set 4 replicas or 8 replicas on Background worker.", architecture, "interview");
    expect(alternativeReplicas.kind).toBe("clarify");
    expect(architecture.nodes.find((node) => node.id === worker.id)?.config.replicas).toBe(worker.config.replicas);

    const conditionalRun = planCandidateSimulation("Run Normal load if I approve it later.", scenario);
    expect(conditionalRun.kind).toBe("clarify");

    const compound = planCandidateMutation("Add a queue and a worker.", architecture, "interview");
    expect(compound.kind).toBe("clarify");

    expect(session.architecture.nodes).toHaveLength(architecture.nodes.length);
    expect(session.architecture.nodes.some((node) => node.type === "worker" && node.id !== worker.id)).toBe(false);
    expect(session.results).toHaveLength(0);
    expect(session.consumedAuthorizationIds).toHaveLength(0);
  });

  it("does not execute a clarified instruction even if a caller supplies an authorization envelope", () => {
    const architecture = graph(["worker"]);
    const session = sessionFor(architecture);
    const planned = planCandidateMutation("Set 4 replicas or 8 replicas on Background worker.", architecture, "interview");
    expect(planned.kind).toBe("clarify");

    const worker = architecture.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");
    const unauthorized = executeToolBatch(session, {
      caller: "offline",
      binding: binding(session),
      authorization: null,
      calls: [{ name: "update_component", args: { nodeId: worker.id, replicas: 4 } }],
      activeRequestId: "req-1",
    });
    expect(unauthorized.ok).toBe(false);
    expect(unauthorized.session.architecture.nodes.find((node) => node.id === worker.id)?.config.replicas).toBe(worker.config.replicas);

    const simulation = planCandidateSimulation("Run Normal load if I approve it later.", session.scenario);
    expect(simulation.kind).toBe("clarify");
    const unapproved = executeToolBatch(session, {
      caller: "offline",
      binding: binding(session),
      authorization: null,
      calls: [{ name: "run_simulation", args: { testId: "dp-normal" } }],
      activeRequestId: "req-1",
    });
    expect(unapproved.ok).toBe(false);
    expect(unapproved.session.results).toHaveLength(0);
  });

  it("still accepts complete affirmative commands and keeps the simulation mode gate", () => {
    const architecture = graph(["client", "message-queue", "worker"]);
    const session = sessionFor(architecture);
    const worker = architecture.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");

    const add = planCandidateMutation("add a queue", emptyArchitecture(), "interview");
    expect(add.kind).toBe("mutate");
    if (add.kind !== "mutate") throw new Error("add");
    const added = executeToolBatch(sessionFor(emptyArchitecture()), {
      caller: "offline",
      binding: binding(sessionFor(emptyArchitecture())),
      authorization: createCandidateAuthorization({
        attemptId: "attempt-1",
        stateGeneration: 0,
        source: "candidate-command",
        mode: "interview",
        operations: add.operations,
      }),
      calls: add.calls,
      activeRequestId: "req-1",
    });
    expect(added.ok).toBe(true);
    expect(added.session.architecture.nodes.some((node) => node.type === "message-queue")).toBe(true);

    const replicas = planCandidateMutation("Set 4 replicas on Background worker", architecture, "interview");
    expect(replicas.kind).toBe("mutate");
    if (replicas.kind !== "mutate") throw new Error("replicas");
    expect(replicas.calls[0]).toMatchObject({ name: "update_component", args: { nodeId: worker.id, replicas: 4 } });
    const scaled = executeToolBatch(session, {
      caller: "offline",
      binding: binding(session),
      authorization: createCandidateAuthorization({
        attemptId: session.attemptId!,
        stateGeneration: session.stateGeneration,
        source: "candidate-command",
        mode: session.mode,
        operations: replicas.operations,
      }),
      calls: replicas.calls,
      activeRequestId: "req-1",
    });
    expect(scaled.ok).toBe(true);
    expect(scaled.session.architecture.nodes.find((node) => node.id === worker.id)?.config.replicas).toBe(4);

    const run = planCandidateSimulation("Run the Normal load test", session.scenario);
    expect(run.kind).toBe("run");
    if (run.kind !== "run") throw new Error("run");
    const mismatched = executeToolBatch(session, {
      caller: "model",
      binding: binding(session),
      authorization: createCandidateAuthorization({
        attemptId: session.attemptId!,
        stateGeneration: session.stateGeneration,
        source: "candidate-command",
        mode: "tutor",
        operations: [{ tool: "run_simulation", targets: [], parameters: { testId: run.testId } }],
      }),
      calls: [{ name: "run_simulation", args: { testId: run.testId } }],
      activeRequestId: "req-1",
    });
    expect(mismatched.ok).toBe(false);
    if (!mismatched.ok) expect(mismatched.code).toBe("unauthorized");
    expect(mismatched.session.results).toHaveLength(0);

    const matched = executeToolBatch(session, {
      caller: "offline",
      binding: binding(session),
      authorization: createCandidateAuthorization({
        attemptId: session.attemptId!,
        stateGeneration: session.stateGeneration,
        source: "candidate-command",
        mode: session.mode,
        operations: [{ tool: "run_simulation", targets: [], parameters: { testId: run.testId } }],
      }),
      calls: [{ name: "run_simulation", args: { testId: run.testId } }],
      activeRequestId: "req-1",
    });
    expect(matched.ok).toBe(true);
    expect(matched.session.results).toHaveLength(1);
  });
});
