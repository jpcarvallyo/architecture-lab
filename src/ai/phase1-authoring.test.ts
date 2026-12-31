import { describe, expect, it } from "vitest";
import { applyCommand } from "../domain/commands";
import { emptyArchitecture } from "../domain/architecture";
import type { Architecture, ComponentType } from "../domain/types";
import { getScenario } from "../scenarios/catalog";
import { evaluateScenarioTest, type TestOutcome } from "../grading/evaluate";
import { gradeAttempt } from "../grading/grade";
import {
  architectureSnapshotHash,
  resultIsStale,
  selectPublicResultsForGrade,
  testConfigIdentity,
} from "../grading/result-identity";
import { CATALOG } from "../domain/catalog";
import {
  createCandidateAuthorization,
  planCandidateMutation,
} from "./authorization";
import { MODEL_TOOL_NAMES } from "./tools";
import {
  commitGraphChange,
  createToolSession,
  executeToolBatch,
  inspectWithTools,
  redoToolSession,
  restoreToolSession,
  undoToolSession,
  type ToolSession,
} from "./tool-executor";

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

function scenarioSession(mode: ToolSession["mode"] = "tutor"): ToolSession {
  const scenario = getScenario("document-processing");
  if (!scenario) throw new Error("missing scenario");
  return {
    ...createToolSession({
      attemptId: "attempt-1",
      mode,
      interviewLocked: mode === "interview",
      reviewUnlocked: false,
      architecture: emptyArchitecture(),
      scenario,
      seed: 3,
    }),
    activeRequestId: "req-1",
  };
}

function envelope(session: ToolSession, operations: Parameters<typeof createCandidateAuthorization>[0]["operations"], source: "candidate-command" | "candidate-approval" = "candidate-command") {
  return createCandidateAuthorization({
    attemptId: session.attemptId!,
    stateGeneration: session.stateGeneration,
    source,
    mode: session.mode,
    operations,
  });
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
  };
}

describe("Phase 1 first-class authoring", () => {
  it("increments stateGeneration on undo and redo even when revision returns", () => {
    let session = scenarioSession();
    const added = applyCommand(session.architecture, { type: "add_component", componentType: "message-queue" });
    session = commitGraphChange(session, added.architecture, "candidate");
    const generationAfterCommit = session.stateGeneration;
    const revisionAfterCommit = session.architecture.revision;
    expect(revisionAfterCommit).toBe(1);
    expect(generationAfterCommit).toBe(1);

    session = undoToolSession(session);
    expect(session.architecture.revision).toBe(0);
    expect(session.stateGeneration).toBe(generationAfterCommit + 1);
    session = { ...session, activeRequestId: "req-stale" };

    const stale = executeToolBatch(session, {
      caller: "model",
      binding: { ...binding(session, "req-stale"), stateGeneration: generationAfterCommit },
      authorization: envelope({ ...session, stateGeneration: generationAfterCommit }, [
        { tool: "add_component", targets: [], parameters: { componentType: "worker" } },
      ]),
      calls: [{ name: "add_component", args: { componentType: "worker" } }],
      activeRequestId: "req-stale",
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.code).toBe("stale-request");
    expect(session.architecture.nodes).toHaveLength(0);

    session = redoToolSession(session);
    expect(session.architecture.revision).toBe(revisionAfterCommit);
    expect(session.stateGeneration).toBe(generationAfterCommit + 2);
    session = { ...session, activeRequestId: "req-redo" };
    const afterRedo = executeToolBatch(session, {
      caller: "model",
      binding: { ...binding(session, "req-redo"), stateGeneration: generationAfterCommit },
      authorization: envelope({ ...session, stateGeneration: generationAfterCommit }, [
        { tool: "add_component", targets: [], parameters: { componentType: "worker" } },
      ]),
      calls: [{ name: "add_component", args: { componentType: "worker" } }],
      activeRequestId: "req-redo",
    });
    expect(afterRedo.ok).toBe(false);
    expect(session.architecture.nodes.some((node) => node.type === "worker")).toBe(false);
  });

  it("rejects a pending mutation after undo or redo and after cancellation", () => {
    let session = scenarioSession();
    const added = applyCommand(session.architecture, { type: "add_component", componentType: "client" });
    session = commitGraphChange(session, added.architecture, "candidate");
    session = { ...session, activeRequestId: "req-pending" };
    const pending = binding(session, "req-pending");
    const authorization = envelope(session, [
      { tool: "add_component", targets: [], parameters: { componentType: "worker" } },
    ]);
    session = undoToolSession(session);
    const undone = executeToolBatch(session, {
      caller: "model",
      binding: pending,
      authorization,
      calls: [{ name: "add_component", args: { componentType: "worker" } }],
      activeRequestId: "req-pending",
    });
    expect(undone.ok).toBe(false);
    expect(undone.session.architecture.nodes).toHaveLength(0);

    session = redoToolSession(session);
    const redone = executeToolBatch(session, {
      caller: "offline",
      binding: pending,
      authorization,
      calls: [{ name: "add_component", args: { componentType: "worker" } }],
      activeRequestId: "req-pending",
    });
    expect(redone.ok).toBe(false);
    expect(redone.session.architecture.nodes.some((node) => node.type === "worker")).toBe(false);

    session = { ...session, activeRequestId: "req-cancel" };
    const cancelled = executeToolBatch(session, {
      caller: "model",
      binding: { ...binding(session, "req-cancel"), cancelled: true },
      authorization: envelope(session, [
        { tool: "add_component", targets: [], parameters: { componentType: "worker" } },
      ]),
      calls: [{ name: "add_component", args: { componentType: "worker" } }],
      activeRequestId: "req-cancel",
    });
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(cancelled.code).toBe("cancelled");
    expect(cancelled.session.architecture.nodes.some((node) => node.type === "worker")).toBe(false);
  });

  it("rejects a request from a previous attempt and a restored-session request", () => {
    let session: ToolSession = { ...scenarioSession(), activeRequestId: "req-old" };
    const pending = binding(session, "req-old");
    const authorization = envelope(session, [
      { tool: "add_component", targets: [], parameters: { componentType: "worker" } },
    ]);
    session = { ...session, attemptId: "attempt-2" };
    const previous = executeToolBatch(session, {
      caller: "model",
      binding: pending,
      authorization,
      calls: [{ name: "add_component", args: { componentType: "worker" } }],
      activeRequestId: "req-old",
    });
    expect(previous.ok).toBe(false);
    expect(previous.session.architecture.nodes).toHaveLength(0);

    session = { ...scenarioSession(), activeRequestId: "req-restore" };
    const live = binding(session, "req-restore");
    const liveAuth = envelope(session, [
      { tool: "add_component", targets: [], parameters: { componentType: "worker" } },
    ]);
    session = restoreToolSession({
      ...session,
      stateGeneration: 4,
      architecture: session.architecture,
    });
    const restored = executeToolBatch(session, {
      caller: "model",
      binding: live,
      authorization: liveAuth,
      calls: [{ name: "add_component", args: { componentType: "worker" } }],
      activeRequestId: "req-restore",
    });
    expect(restored.ok).toBe(false);
    expect(session.activeRequestId).toBeNull();
    expect(restored.session.architecture.nodes).toHaveLength(0);
  });

  it("rejects model mutations without an envelope and rejects expanded authorization", () => {
    const session = scenarioSession("interview");
    const unauthorized = executeToolBatch(session, {
      caller: "model",
      binding: binding(session),
      authorization: null,
      calls: [{ name: "add_component", args: { componentType: "message-queue" } }],
      activeRequestId: "req-1",
    });
    expect(unauthorized.ok).toBe(false);
    expect(unauthorized.session.architecture.nodes).toHaveLength(0);

    const tutor = scenarioSession("tutor");
    const tutorUnauthorized = executeToolBatch(tutor, {
      caller: "model",
      binding: binding(tutor),
      authorization: null,
      calls: [{ name: "add_component", args: { componentType: "message-queue" } }],
      activeRequestId: "req-1",
    });
    expect(tutorUnauthorized.ok).toBe(false);

    const authorization = envelope(session, [
      { tool: "add_component", targets: [], parameters: { componentType: "message-queue" } },
    ]);
    const extra = executeToolBatch(session, {
      caller: "model",
      binding: binding(session),
      authorization,
      calls: [{ name: "add_component", args: { componentType: "message-queue", label: "Hidden queue" } }],
      activeRequestId: "req-1",
    });
    expect(extra.ok).toBe(false);
    expect(extra.session.architecture.nodes).toHaveLength(0);

    const offline = executeToolBatch(session, {
      caller: "offline",
      binding: binding(session),
      authorization: null,
      calls: [{ name: "add_component", args: { componentType: "message-queue" } }],
      activeRequestId: "req-1",
    });
    expect(offline.ok).toBe(false);
    if (!offline.ok && !unauthorized.ok) expect(offline.code).toBe(unauthorized.code);
  });

  it("clarifies an ambiguous interview instruction and commits an exact candidate mutation", () => {
    const session = scenarioSession("interview");
    const ambiguous = planCandidateMutation("make this more reliable", session.architecture, "interview");
    expect(ambiguous.kind).toBe("clarify");
    expect(session.architecture.nodes).toHaveLength(0);

    const planned = planCandidateMutation("add a queue", session.architecture, "interview");
    expect(planned.kind).toBe("mutate");
    if (planned.kind !== "mutate") throw new Error("expected mutation");
    const committed = executeToolBatch(session, {
      caller: "offline",
      binding: binding(session),
      authorization: envelope(session, planned.operations),
      calls: planned.calls,
      activeRequestId: "req-1",
    });
    expect(committed.ok).toBe(true);
    expect(committed.session.architecture.nodes.some((node) => node.type === "message-queue")).toBe(true);
    expect(committed.session.stateGeneration).toBe(1);
    expect(committed.session.activity.at(-1)?.source).toBe("assistant");
    expect(committed.session.activity.at(-1)?.summary).toMatch(/What changed|Added/i);
  });

  it("keeps a tutor proposal off the graph until exact approval", () => {
    const session = scenarioSession("tutor");
    const proposal = envelope(session, [
      { tool: "add_component", targets: [], parameters: { componentType: "worker" } },
    ]);
    const proposed = executeToolBatch(session, {
      caller: "model",
      binding: binding(session),
      authorization: null,
      proposal,
      calls: [{ name: "add_component", args: { componentType: "worker" } }],
      activeRequestId: "req-1",
    });
    expect(proposed.ok).toBe(false);
    expect(proposed.session.architecture.nodes).toHaveLength(0);
    expect(proposed.session.pendingProposal?.authorizationId).toBe(proposal.authorizationId);

    const approved = executeToolBatch({ ...proposed.session, activeRequestId: "req-approve" }, {
      caller: "model",
      binding: binding(proposed.session, "req-approve"),
      authorization: createCandidateAuthorization({
        ...proposal,
        source: "candidate-approval",
        stateGeneration: proposed.session.stateGeneration,
      }),
      calls: [{ name: "add_component", args: { componentType: "worker" } }],
      activeRequestId: "req-approve",
    });
    expect(approved.ok).toBe(true);
    expect(approved.session.architecture.nodes.some((node) => node.type === "worker")).toBe(true);

    let edited = commitGraphChange(session, applyCommand(session.architecture, { type: "add_component", componentType: "client" }).architecture, "candidate");
    edited = { ...edited, pendingProposal: proposal };
    edited = { ...edited, activeRequestId: "req-late" };
    const staleApproval = executeToolBatch(edited, {
      caller: "model",
      binding: binding(edited, "req-late"),
      authorization: createCandidateAuthorization({
        ...proposal,
        source: "candidate-approval",
        stateGeneration: proposal.stateGeneration,
      }),
      calls: [{ name: "add_component", args: { componentType: "worker" } }],
      activeRequestId: "req-late",
    });
    expect(staleApproval.ok).toBe(false);
    expect(staleApproval.session.architecture.nodes.some((node) => node.type === "worker")).toBe(false);
  });

  it("rejects a batch when one command is unauthorized and does not expose replace_architecture", () => {
    expect(MODEL_TOOL_NAMES).not.toContain("replace_architecture");
    const session = scenarioSession("tutor");
    const withClient = commitGraphChange(
      session,
      applyCommand(session.architecture, { type: "add_component", componentType: "client" }).architecture,
      "candidate",
    );
    const clientId = withClient.architecture.nodes[0]!.id;
    const authorization = envelope(withClient, [
      { tool: "add_component", targets: [], parameters: { componentType: "worker" } },
    ]);
    const batch = executeToolBatch(withClient, {
      caller: "model",
      binding: binding(withClient),
      authorization,
      calls: [
        {
          name: "apply_architecture_changes",
          args: {
            commands: [
              { name: "add_component", args: { componentType: "worker" } },
              { name: "remove_component", args: { nodeId: clientId } },
            ],
          },
        },
      ],
      activeRequestId: "req-1",
    });
    expect(batch.ok).toBe(false);
    expect(batch.session.architecture.nodes).toHaveLength(1);
    expect(batch.session.architecture.nodes[0]?.id).toBe(clientId);
    expect(batch.session.stateGeneration).toBe(withClient.stateGeneration);
  });

  it("rejects replay of a consumed authorization", () => {
    const session = scenarioSession("interview");
    const authorization = envelope(session, [
      { tool: "add_component", targets: [], parameters: { componentType: "message-queue" } },
    ]);
    const first = executeToolBatch(session, {
      caller: "model",
      binding: binding(session),
      authorization,
      calls: [{ name: "add_component", args: { componentType: "message-queue" } }],
      activeRequestId: "req-1",
    });
    expect(first.ok).toBe(true);
    const replay = executeToolBatch({ ...first.session, activeRequestId: "req-2" }, {
      caller: "model",
      binding: binding(first.session, "req-2"),
      authorization,
      calls: [{ name: "add_component", args: { componentType: "message-queue" } }],
      activeRequestId: "req-2",
    });
    expect(replay.ok).toBe(false);
    expect(replay.session.architecture.nodes.filter((node) => node.type === "message-queue")).toHaveLength(1);
  });

  it("omits interview secrets from inspect tools and returns the full catalog", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("missing scenario");
    const session = scenarioSession("interview");
    const requirements = inspectWithTools(session, { name: "inspect_requirements", args: {} });
    expect(requirements.ok).toBe(true);
    const encoded = JSON.stringify(requirements.ok ? requirements.result : requirements);
    expect(encoded).not.toContain(scenario.hiddenTests[0]?.id ?? "hidden");
    expect(encoded).not.toContain(scenario.teachingNotes[0]?.pattern ?? "pattern");
    expect(encoded).not.toContain(scenario.referenceOutline[0] ?? "reference");

    const catalog = inspectWithTools(session, { name: "list_available_components", args: {} });
    expect(catalog.ok).toBe(true);
    if (!catalog.ok) throw new Error("catalog");
    const listed = catalog.result as Array<{ type: string }>;
    expect(listed).toHaveLength(CATALOG.length);
    expect(listed.map((entry) => entry.type).sort()).toEqual(CATALOG.map((entry) => entry.type).sort());

    const hidden = inspectWithTools(session, { name: "inspect_hidden_tests", args: {} });
    expect(hidden.ok).toBe(false);
  });

  it("requires a candidate request before an interview public test and binds the result", () => {
    const session = scenarioSession("interview");
    const denied = executeToolBatch(session, {
      caller: "model",
      binding: binding(session),
      authorization: null,
      calls: [{ name: "run_simulation", args: { testId: "dp-normal" } }],
      activeRequestId: "req-1",
    });
    expect(denied.ok).toBe(false);
    expect(denied.session.results).toHaveLength(0);

    const authorization = envelope(session, [
      { tool: "run_simulation", targets: [], parameters: { testId: "dp-normal" } },
    ]);
    const ran = executeToolBatch(session, {
      caller: "model",
      binding: binding(session),
      authorization,
      calls: [{ name: "run_simulation", args: { testId: "dp-normal" } }],
      activeRequestId: "req-1",
    });
    expect(ran.ok).toBe(true);
    const result = ran.session.results[0]!;
    expect(result.scenarioId).toBe("document-processing");
    expect(result.seed).toBe(3);
    expect(result.snapshotHash).toBe(architectureSnapshotHash(session.architecture));
    expect(result.stateGeneration).toBe(session.stateGeneration);
    expect(result.revision).toBe(session.architecture.revision);
    expect(result.testConfigId).toBe(testConfigIdentity(session.scenario!, session.scenario!.publicTests[0]!));

    const hidden = executeToolBatch({ ...session, activeRequestId: "req-hidden" }, {
      caller: "candidate",
      binding: binding(session, "req-hidden"),
      authorization: envelope(session, [
        { tool: "run_simulation", targets: [], parameters: { testId: "dp-primary" } },
      ]),
      calls: [{ name: "run_simulation", args: { testId: "dp-primary" } }],
      activeRequestId: "req-hidden",
    });
    expect(hidden.ok).toBe(false);
  });

  it("marks a historical public pass stale and grades the rerun after a required component is removed", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("missing scenario");
    let architecture = graph(
      ["client", "api-gateway", "message-queue", "worker", "postgres"],
      [[0, 1], [1, 2], [2, 3], [3, 4]],
    );
    const worker = architecture.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");
    const scaled = applyCommand(architecture, {
      type: "update_component",
      nodeId: worker.id,
      config: { replicas: 8, capacityPerReplica: 200, maxConcurrency: 400 },
    });
    if (!scaled.ok) throw new Error(scaled.error);
    architecture = scaled.architecture;

    let session: ToolSession = {
      ...createToolSession({
        attemptId: "attempt-grade",
        mode: "interview",
        interviewLocked: true,
        reviewUnlocked: false,
        architecture,
        scenario,
        seed: 3,
      }),
      activeRequestId: "req-run",
    };
    const normal = scenario.publicTests.find((test) => test.id === "dp-normal");
    if (!normal) throw new Error("normal");
    const passed = executeToolBatch(session, {
      caller: "candidate",
      binding: binding(session, "req-run"),
      authorization: null,
      calls: [{ name: "run_simulation", args: { testId: "dp-normal" } }],
      activeRequestId: "req-run",
    });
    expect(passed.ok).toBe(true);
    const original = passed.session.results[0]!;
    expect(original.passed).toBe(true);
    expect(original.snapshotHash).toBe(architectureSnapshotHash(architecture));

    const queue = architecture.nodes.find((node) => node.type === "message-queue");
    if (!queue) throw new Error("queue");
    const removed = applyCommand(architecture, { type: "remove_component", nodeId: queue.id });
    if (!removed.ok) throw new Error(removed.error);
    session = commitGraphChange(passed.session, removed.architecture, "candidate");
    expect(resultIsStale(original, session)).toBe(true);

    const legacy = { ...original, snapshotHash: undefined, scenarioId: undefined, seed: undefined, stateGeneration: undefined } as TestOutcome;
    expect(resultIsStale(legacy, session)).toBe(true);

    const foreign = { ...original, scenarioId: "campaign-generation", seed: 99, testConfigId: "other" };
    expect(resultIsStale(foreign, session)).toBe(true);

    const graded = selectPublicResultsForGrade(session, scenario, [original, legacy]);
    const normalResult = graded.find((result) => result.testId === "dp-normal");
    expect(normalResult?.passed).toBe(false);
    expect(normalResult?.snapshotHash).toBe(architectureSnapshotHash(session.architecture));
    expect(resultIsStale(normalResult!, session)).toBe(false);

    const report = gradeAttempt({
      scenario,
      architecture: session.architecture,
      justification: {
        requirements: "Uploads must be accepted quickly and documents must finish processing without being lost.",
        constraints: "Worker capacity and database writes are the scarce resources under peak ingest.",
        choices: "A queue separates acceptance from processing, and workers scale to the peak arrival rate.",
        alternatives: "Synchronous processing would couple upload latency to document work and fail at peak.",
        tradeoffs: "The queue adds delay and operational visibility work in exchange for absorbing bursts.",
        evidence: "Peak load failed with two small workers and passed after the worker pool was scaled.",
        reconsider: "I would reconsider if queue delay stayed high after adding capacity.",
        unresolved: "Cross-region failover and poison-message handling still need a dedicated drill.",
      },
      publicResults: graded,
      userMutations: 1,
      assistantMutations: 0,
      seed: 3,
    });
    expect(report.publicResults.find((result) => result.testId === "dp-normal")?.passed).toBe(false);
    expect(evaluateScenarioTest(scenario, architecture, normal, 3).passed).toBe(true);
  });
});
