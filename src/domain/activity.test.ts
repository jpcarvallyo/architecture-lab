import { describe, expect, it } from "vitest";
import { applyCommand } from "./commands";
import { emptyArchitecture } from "./architecture";
import { activityFromCommit, suggestedPrompts } from "./activity";
import { getScenario } from "../scenarios/catalog";

describe("architecture mutation activity", () => {
  it("describes a committed add from the candidate and marks the new node", () => {
    const before = emptyArchitecture();
    const added = applyCommand(before, { type: "add_component", componentType: "message-queue" });
    if (!added.ok || !added.createdId) throw new Error("add failed");
    const entry = activityFromCommit({
      before,
      after: added.architecture,
      source: "candidate",
      kind: "mutation",
    });
    expect(entry?.revision).toBe(added.architecture.revision);
    expect(entry?.source).toBe("candidate");
    expect(entry?.summary).toContain("What changed");
    expect(entry?.lines.some((line) => line.kind === "added" && line.text.includes("Message queue"))).toBe(true);
    expect(entry?.newNodeIds).toEqual([added.createdId]);
  });

  it("does not create activity when a connection is rejected", () => {
    const before = emptyArchitecture();
    const client = applyCommand(before, { type: "add_component", componentType: "client" });
    if (!client.ok || !client.createdId) throw new Error("client failed");
    const database = applyCommand(client.architecture, { type: "add_component", componentType: "postgres" });
    if (!database.ok || !database.createdId) throw new Error("database failed");
    const rejected = applyCommand(database.architecture, {
      type: "connect_components",
      sourceId: client.createdId,
      targetId: database.createdId,
    });
    expect(rejected.ok).toBe(false);
    expect(
      activityFromCommit({
        before: database.architecture,
        after: rejected.architecture,
        source: "candidate",
        kind: "mutation",
      }),
    ).toBeNull();
  });

  it("ignores a move that only changes position", () => {
    const before = emptyArchitecture();
    const added = applyCommand(before, { type: "add_component", componentType: "worker" });
    if (!added.ok || !added.createdId) throw new Error("add failed");
    const moved = applyCommand(added.architecture, {
      type: "move_component",
      nodeId: added.createdId,
      position: { x: 240, y: 160 },
    });
    if (!moved.ok) throw new Error("move failed");
    expect(
      activityFromCommit({
        before: added.architecture,
        after: moved.architecture,
        source: "candidate",
        kind: "mutation",
      }),
    ).toBeNull();
  });

  it("groups an assistant add and its connections into one entry", () => {
    let architecture = emptyArchitecture();
    const client = applyCommand(architecture, { type: "add_component", componentType: "client", label: "Client" });
    if (!client.ok) throw new Error("client failed");
    architecture = client.architecture;
    const worker = applyCommand(architecture, { type: "add_component", componentType: "worker", label: "Background worker" });
    if (!worker.ok) throw new Error("worker failed");
    const before = worker.architecture;
    const queue = applyCommand(before, { type: "add_component", componentType: "message-queue" });
    if (!queue.ok || !queue.createdId) throw new Error("queue failed");
    const linked = applyCommand(queue.architecture, {
      type: "connect_components",
      sourceId: client.createdId!,
      targetId: queue.createdId,
    });
    if (!linked.ok) throw new Error("connect failed");
    const entry = activityFromCommit({
      before,
      after: linked.architecture,
      source: "assistant",
      kind: "mutation",
    });
    expect(entry?.source).toBe("assistant");
    expect(entry?.grouped).toBe(true);
    expect(entry?.lines.some((line) => line.kind === "added")).toBe(true);
    expect(entry?.lines.some((line) => line.kind === "connected")).toBe(true);
    expect(entry?.revision).toBe(linked.architecture.revision);
  });

  it("keeps activity identities unique across repeated undo and redo", () => {
    const ids: string[] = [];
    let architecture = emptyArchitecture();
    const record = (before: typeof architecture, after: typeof architecture, kind: "mutation" | "undo" | "redo") => {
      const entry = activityFromCommit({ before, after, source: "candidate", kind });
      if (!entry) throw new Error("missing activity");
      ids.push(entry.id);
      architecture = after;
    };
    const added = applyCommand(architecture, { type: "add_component", componentType: "worker" });
    if (!added.ok) throw new Error("add failed");
    record(architecture, added.architecture, "mutation");
    const afterAdd = added.architecture;
    record(afterAdd, emptyArchitecture(), "undo");
    record(emptyArchitecture(), afterAdd, "redo");
    record(afterAdd, emptyArchitecture(), "undo");
    record(emptyArchitecture(), afterAdd, "redo");
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(5);
  });

  it("records an undo from the committed graphs", () => {
    const before = emptyArchitecture();
    const added = applyCommand(before, { type: "add_component", componentType: "redis-cache" });
    if (!added.ok) throw new Error("add failed");
    const entry = activityFromCommit({
      before: added.architecture,
      after: before,
      source: "candidate",
      kind: "undo",
    });
    expect(entry?.kind).toBe("undo");
    expect(entry?.lines.some((line) => line.kind === "removed")).toBe(true);
    expect(entry?.summary).toContain("Undo");
  });

  it("keeps interview prompts neutral and lets tutor mode offer a recommendation", () => {
    const scenario = getScenario("document-processing");
    if (!scenario) throw new Error("missing scenario");
    const interview = suggestedPrompts({ mode: "interview", interviewLocked: true, scenario, selectedLabel: "Background worker" });
    expect(interview.join(" ")).not.toMatch(/recommend|hidden test|add a queue/i);
    expect(interview.some((prompt) => /requirement|inspect|run/i.test(prompt))).toBe(true);
    const tutor = suggestedPrompts({ mode: "tutor", interviewLocked: false, scenario, selectedLabel: "Background worker" });
    expect(tutor.some((prompt) => /recommend/i.test(prompt))).toBe(true);
  });
});
