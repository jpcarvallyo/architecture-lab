/** @vitest-environment jsdom */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { connectionError } from "../domain/connections";
import { useLabStore } from "./lab-store";

async function clearDesign() {
  for (const edge of [...useLabStore.getState().architecture.edges]) {
    useLabStore.getState().dispatch({ type: "disconnect_components", edgeId: edge.id });
  }
  for (const node of [...useLabStore.getState().architecture.nodes]) {
    useLabStore.getState().dispatch({ type: "remove_component", nodeId: node.id });
  }
  useLabStore.setState({ conversation: [], tutorStep: 0, past: [], future: [] });
}

async function startInterview() {
  if (useLabStore.getState().interviewLocked) {
    await useLabStore.getState().abandonToTutor();
  }
  await useLabStore.getState().startScenario("document-processing", "interview");
  await clearDesign();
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

async function startMode(mode: "guided" | "interview") {
  if (useLabStore.getState().interviewLocked) {
    await useLabStore.getState().abandonToTutor();
  }
  await useLabStore.getState().startScenario("document-processing", mode);
  await clearDesign();
}

function nodeNamed(label: string) {
  const node = useLabStore.getState().architecture.nodes.find((item) => item.label === label);
  if (!node) throw new Error(label);
  return node;
}

describe("askAssistant command results", () => {
  it("adds a component between two others in guided mode and one undo reverses the whole change", async () => {
    await startMode("guided");
    const store = useLabStore.getState();
    store.dispatch({ type: "add_component", componentType: "api-gateway" });
    store.dispatch({ type: "add_component", componentType: "worker" });
    const gateway = nodeNamed("API gateway");
    const worker = nodeNamed("Background worker");
    store.dispatch({ type: "connect_components", sourceId: gateway.id, targetId: worker.id, kind: "sync" });

    await useLabStore.getState().askAssistant("Add a queue between API gateway and Background worker");
    let state = useLabStore.getState();
    const queue = state.architecture.nodes.find((node) => node.type === "message-queue");
    expect(queue?.label).toBe("Message queue");
    expect(state.architecture.edges.some((edge) => edge.source === gateway.id && edge.target === worker.id)).toBe(true);
    expect(state.architecture.edges.some((edge) => edge.source === gateway.id && edge.target === queue?.id && edge.kind === "sync")).toBe(true);
    expect(state.architecture.edges.some((edge) => edge.source === queue?.id && edge.target === worker.id && edge.kind === "sync")).toBe(true);
    expect(state.conversation.at(-1)?.text).toContain("Added Message queue");
    expect(state.conversation.at(-1)?.text).toContain("sync");
    expect(state.conversation.at(-1)?.text).toContain("already connected directly");
    expect(state.conversation.at(-1)?.text).not.toContain("message-queue");

    useLabStore.getState().undo();
    state = useLabStore.getState();
    expect(state.architecture.nodes.some((node) => node.type === "message-queue")).toBe(false);
    expect(state.architecture.edges).toHaveLength(1);
    expect(state.architecture.edges[0]?.source).toBe(gateway.id);
    expect(state.architecture.edges[0]?.target).toBe(worker.id);
  });

  it("adds a component between two others in a locked interview", async () => {
    await startMode("interview");
    const store = useLabStore.getState();
    store.dispatch({ type: "add_component", componentType: "api-gateway" });
    store.dispatch({ type: "add_component", componentType: "worker" });
    const gateway = nodeNamed("API gateway");
    const worker = nodeNamed("Background worker");

    await useLabStore.getState().askAssistant("Please add a queue between API gateway and Background worker");
    const state = useLabStore.getState();
    const queue = state.architecture.nodes.find((node) => node.type === "message-queue");
    expect(queue).toBeTruthy();
    expect(state.architecture.edges).toHaveLength(2);
    expect(state.architecture.edges.every((edge) => edge.kind === "sync")).toBe(true);
    expect(state.architecture.edges.some((edge) => edge.source === gateway.id && edge.target === queue?.id)).toBe(true);
    expect(state.architecture.edges.some((edge) => edge.source === queue?.id && edge.target === worker.id)).toBe(true);
    expect(state.conversation.at(-1)?.text).toContain("Added Message queue");
  });

  it("accepts the replica command forms and a leading please", async () => {
    await startMode("guided");
    useLabStore.getState().dispatch({ type: "add_component", componentType: "worker" });
    const worker = nodeNamed("Background worker");

    await useLabStore.getState().askAssistant("Please set Background worker to 4 replicas");
    expect(useLabStore.getState().architecture.nodes.find((node) => node.id === worker.id)?.config.replicas).toBe(4);
    await useLabStore.getState().askAssistant("set Background worker replicas to 6");
    expect(useLabStore.getState().architecture.nodes.find((node) => node.id === worker.id)?.config.replicas).toBe(6);
    await useLabStore.getState().askAssistant("Set 3 replicas on Background worker");
    expect(useLabStore.getState().architecture.nodes.find((node) => node.id === worker.id)?.config.replicas).toBe(3);
  });

  it("explains an unclear replica command without naming an unstated component", async () => {
    await startMode("interview");
    useLabStore.getState().dispatch({ type: "add_component", componentType: "worker" });
    await useLabStore.getState().askAssistant("Set 4 replicas");
    const reply = useLabStore.getState().conversation.at(-1)?.text ?? "";
    expect(useLabStore.getState().architecture.nodes.find((node) => node.type === "worker")?.config.replicas).toBe(2);
    expect(reply).toContain('Use "Set 4 replicas on <component>"');
    expect(reply).not.toMatch(/Background worker|Message queue|Redis cache/);

    await useLabStore.getState().askAssistant("Set 501 replicas on Background worker");
    expect(useLabStore.getState().conversation.at(-1)?.text).toBe("Replicas can be 1 to 500.");
    expect(useLabStore.getState().architecture.nodes.find((node) => node.type === "worker")?.config.replicas).toBe(2);
  });

  it("answers design questions without changing the design", async () => {
    const questions = [
      "How do I make this more reliable?",
      "Should I remove the queue?",
      "What do more replicas do?",
    ];
    const guidedReplies = [
      "You asked about this design: Background worker. Which requirement should this placement satisfy: Document processing happens asynchronously after the upload is accepted.",
      "You asked about this design: Background worker. Which requirement should this placement satisfy: Document processing happens asynchronously after the upload is accepted.",
      "I can inspect the architecture or requirements, add a named component, connect named components, or change a replica count. Simulation numbers come only from the simulator.",
    ];
    const interviewReply = "Interview mode can clarify the prompt and ask how your choice meets it. It will not confirm a design or name a fix. What requirement is this part of the design supposed to satisfy, and what evidence would show that? Requirement to account for: Document processing happens asynchronously after the upload is accepted.";

    for (const mode of ["guided", "interview"] as const) {
      await startMode(mode);
      useLabStore.getState().dispatch({ type: "add_component", componentType: "worker" });
      const before = useLabStore.getState().architecture;
      for (const [index, question] of questions.entries()) {
        useLabStore.setState({ tutorStep: 0 });
        await useLabStore.getState().askAssistant(question);
        const state = useLabStore.getState();
        expect(state.architecture).toEqual(before);
        expect(state.conversation.at(-1)?.text).toBe(mode === "guided" ? guidedReplies[index] : (index === 2 ? guidedReplies[2] : interviewReply));
      }
      await useLabStore.getState().askAssistant("Why do I need 3 replicas?");
      const after = useLabStore.getState();
      expect(after.architecture.nodes.find((node) => node.type === "worker")?.config.replicas).toBe(2);
      expect(after.architecture.nodes).toHaveLength(1);
      expect(after.conversation.at(-1)?.text).not.toMatch(/Set Background worker replicas/);
    }
  });
});

const GUIDED_CONNECT_QUESTION =
  "You asked about this design: API gateway, Background worker. Which requirement should this placement satisfy: Document processing happens asynchronously after the upload is accepted.";
const INTERVIEW_CONNECT_QUESTION =
  "Interview mode can clarify the prompt and ask how your choice meets it. It will not confirm a design or name a fix. What requirement is this part of the design supposed to satisfy, and what evidence would show that? Requirement to account for: Document processing happens asynchronously after the upload is accepted.";

function edgeLabels() {
  const architecture = useLabStore.getState().architecture;
  return architecture.edges.map((edge) => {
    const source = architecture.nodes.find((node) => node.id === edge.source)?.label;
    const target = architecture.nodes.find((node) => node.id === edge.target)?.label;
    return `${source}->${target}:${edge.kind}`;
  });
}

function nodeLabels() {
  return useLabStore.getState().architecture.nodes.map((node) => node.label).sort();
}

describe("askAssistant connection replies and kinds", () => {
  for (const mode of ["guided", "interview"] as const) {
    it(`keeps the connection reason when ${mode} mode cannot connect Background worker to Client`, async () => {
      await startMode(mode);
      const store = useLabStore.getState();
      store.dispatch({ type: "add_component", componentType: "worker" });
      store.dispatch({ type: "add_component", componentType: "client" });
      const worker = nodeNamed("Background worker");
      const client = nodeNamed("Client");
      const fullReason = connectionError(worker, client);
      if (!fullReason) throw new Error("expected illegal connection");

      await useLabStore.getState().askAssistant("Connect Background worker to Client");
      const state = useLabStore.getState();
      expect(state.architecture.edges).toHaveLength(0);
      expect(nodeLabels()).toEqual(["Background worker", "Client"]);
      expect(state.conversation.at(-1)?.text).not.toBe("Replicas can be 1 to 500.");
      expect(state.conversation.at(-1)?.text).toBe(
        mode === "interview" ? "Background worker cannot connect to Client." : fullReason,
      );
    });

    it(`leaves an illegal connection unchanged in ${mode} mode and does not reverse it`, async () => {
      await startMode(mode);
      const store = useLabStore.getState();
      store.dispatch({ type: "add_component", componentType: "client" });
      store.dispatch({ type: "add_component", componentType: "postgres" });
      const client = nodeNamed("Client");
      const database = nodeNamed("PostgreSQL");
      const fullReason = connectionError(client, database);
      if (!fullReason) throw new Error("expected illegal connection");

      await useLabStore.getState().askAssistant("Connect Client to PostgreSQL");
      let state = useLabStore.getState();
      expect(state.architecture.edges).toHaveLength(0);
      expect(nodeLabels()).toEqual(["Client", "PostgreSQL"]);
      expect(state.conversation.at(-1)?.text).toBe(
        mode === "interview" ? "Client cannot connect to PostgreSQL." : fullReason,
      );
      if (mode === "interview") {
        expect(state.conversation.at(-1)?.text).not.toContain("can connect to");
      } else {
        expect(state.conversation.at(-1)?.text).toContain("Client can connect to");
      }

      await useLabStore.getState().askAssistant("Connect PostgreSQL to Client");
      state = useLabStore.getState();
      expect(state.architecture.edges).toHaveLength(0);
      expect(edgeLabels()).toEqual([]);
      expect(state.conversation.at(-1)?.text).toBe(
        mode === "interview"
          ? "PostgreSQL cannot connect to Client."
          : connectionError(database, client),
      );
    });

    it(`does not apply a partial between-add when a connection is illegal in ${mode} mode`, async () => {
      await startMode(mode);
      const store = useLabStore.getState();
      store.dispatch({ type: "add_component", componentType: "client" });
      store.dispatch({ type: "add_component", componentType: "postgres" });
      const queue = { type: "message-queue" as const, label: "Message queue" };
      const database = nodeNamed("PostgreSQL");
      const fullReason = connectionError(queue, database);
      if (!fullReason) throw new Error("expected illegal connection");

      await useLabStore.getState().askAssistant("Add a queue between Client and PostgreSQL");
      const state = useLabStore.getState();
      expect(state.architecture.nodes.some((node) => node.type === "message-queue")).toBe(false);
      expect(state.architecture.edges).toHaveLength(0);
      expect(nodeLabels()).toEqual(["Client", "PostgreSQL"]);
      expect(state.conversation.at(-1)?.text).toBe(
        mode === "interview" ? "Message queue cannot connect to PostgreSQL." : fullReason,
      );
    });

    it(`answers what to connect the API gateway to without guessing in ${mode} mode`, async () => {
      await startMode(mode);
      const store = useLabStore.getState();
      store.dispatch({ type: "add_component", componentType: "api-gateway" });
      store.dispatch({ type: "add_component", componentType: "worker" });
      const before = useLabStore.getState().architecture;

      await useLabStore.getState().askAssistant("What should I connect API gateway to?");
      const state = useLabStore.getState();
      expect(state.architecture).toEqual(before);
      expect(state.conversation.at(-1)?.text).not.toContain("I will not guess the topology in interview mode");
      expect(state.conversation.at(-1)?.text).toBe(
        mode === "interview" ? INTERVIEW_CONNECT_QUESTION : GUIDED_CONNECT_QUESTION,
      );
    });

    it(`sets async and sync connections from the command suffix in ${mode} mode`, async () => {
      await startMode(mode);
      let store = useLabStore.getState();
      store.dispatch({ type: "add_component", componentType: "api-gateway" });
      store.dispatch({ type: "add_component", componentType: "message-queue" });
      const gateway = nodeNamed("API gateway");
      const queue = nodeNamed("Message queue");

      await useLabStore.getState().askAssistant("Connect API gateway to Message queue async");
      let state = useLabStore.getState();
      expect(state.architecture.edges).toHaveLength(1);
      expect(state.architecture.edges[0]).toMatchObject({
        source: gateway.id,
        target: queue.id,
        kind: "async",
      });
      expect(state.conversation.at(-1)?.text).toBe("Connected API gateway to Message queue with an async connection.");

      await startMode(mode);
      store = useLabStore.getState();
      store.dispatch({ type: "add_component", componentType: "client" });
      store.dispatch({ type: "add_component", componentType: "api-gateway" });
      const client = nodeNamed("Client");
      const nextGateway = nodeNamed("API gateway");

      await useLabStore.getState().askAssistant("Connect Client to API gateway sync");
      state = useLabStore.getState();
      expect(state.architecture.edges).toHaveLength(1);
      expect(state.architecture.edges[0]).toMatchObject({
        source: client.id,
        target: nextGateway.id,
        kind: "sync",
      });
      expect(state.conversation.at(-1)?.text).toBe("Connected Client to API gateway with a sync connection.");
    });
  }
});
