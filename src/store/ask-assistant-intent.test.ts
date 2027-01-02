/** @vitest-environment jsdom */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { useLabStore } from "./lab-store";

async function startInterview() {
  if (useLabStore.getState().interviewLocked) {
    await useLabStore.getState().abandonToTutor();
  }
  await useLabStore.getState().startScenario("document-processing", "interview");
  const store = useLabStore.getState();
  expect(store.attemptId).toBeTruthy();
  expect(store.architecture.nodes).toHaveLength(0);
  store.dispatch({ type: "add_component", componentType: "worker" });
}

describe("askAssistant mutation intent", () => {
  beforeEach(async () => {
    await startInterview();
  });

  it("does not mint authorization or mutate for unsupported suffixes and replica ranges", async () => {
    const before = useLabStore.getState();
    const worker = before.architecture.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");
    const generation = before.stateGeneration;
    const consumed = before.consumedAuthorizationIds.length;

    await useLabStore.getState().askAssistant("Add a queue pending approval.");
    let state = useLabStore.getState();
    expect(state.architecture.nodes.some((node) => node.type === "message-queue")).toBe(false);
    expect(state.stateGeneration).toBe(generation);
    expect(state.consumedAuthorizationIds).toHaveLength(consumed);
    expect(state.conversation.at(-1)?.text.toLowerCase()).toMatch(/exact|clarif|name/);

    await useLabStore.getState().askAssistant("Set 4–8 replicas on Background worker.");
    state = useLabStore.getState();
    expect(state.architecture.nodes.find((node) => node.id === worker.id)?.config.replicas).toBe(worker.config.replicas);
    expect(state.stateGeneration).toBe(generation);
    expect(state.consumedAuthorizationIds).toHaveLength(consumed);
  });

  it("still applies a complete affirmative add and replica command", async () => {
    await useLabStore.getState().askAssistant("add a queue");
    let state = useLabStore.getState();
    expect(state.architecture.nodes.some((node) => node.type === "message-queue")).toBe(true);
    expect(state.consumedAuthorizationIds.length).toBeGreaterThan(0);

    const worker = state.architecture.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");
    await useLabStore.getState().askAssistant("Set 4 replicas on Background worker");
    state = useLabStore.getState();
    expect(state.architecture.nodes.find((node) => node.id === worker.id)?.config.replicas).toBe(4);
  });
});
