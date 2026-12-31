import { describe, expect, it } from "vitest";
import { applyCommand } from "../domain/commands";
import { emptyArchitecture } from "../domain/architecture";
import type { Architecture, ComponentType } from "../domain/types";
import { planCandidateMutation } from "./authorization";

function graph(nodes: ComponentType[]): Architecture {
  let architecture = emptyArchitecture();
  for (const type of nodes) {
    const added = applyCommand(architecture, { type: "add_component", componentType: type });
    if (!added.ok || !added.createdId) throw new Error(added.error);
    architecture = added.architecture;
  }
  return architecture;
}

describe("bounded mutation command grammar", () => {
  it("clarifies unsupported suffixes, ranges, alternatives, and conditions without planning a mutation", () => {
    const architecture = graph(["client", "message-queue", "worker"]);
    const worker = architecture.nodes.find((node) => node.type === "worker");
    if (!worker) throw new Error("worker");

    const pending = planCandidateMutation("Add a queue pending approval.", architecture, "interview");
    expect(pending.kind).toBe("clarify");

    const range = planCandidateMutation("Set 4–8 replicas on Background worker.", architecture, "interview");
    expect(range.kind).toBe("clarify");
    expect(architecture.nodes.find((node) => node.id === worker.id)?.config.replicas).toBe(worker.config.replicas);

    expect(planCandidateMutation("Set 4-8 replicas on Background worker.", architecture, "interview").kind).toBe("clarify");
    expect(planCandidateMutation("Add a queue or a worker.", architecture, "interview").kind).toBe("clarify");
    expect(planCandidateMutation("Set 4 replicas or 8 replicas on Background worker.", architecture, "interview").kind).toBe("clarify");
    expect(planCandidateMutation("Add a queue and a worker.", architecture, "interview").kind).toBe("clarify");
    expect(planCandidateMutation("set 4 replicas", architecture, "interview").kind).toBe("clarify");
  });

  it("accepts only complete affirmative commands with exact aliases, targets, and one replica count", () => {
    const architecture = graph(["client", "api-gateway", "message-queue", "worker"]);
    const queue = architecture.nodes.find((node) => node.type === "message-queue");
    const worker = architecture.nodes.find((node) => node.type === "worker");
    if (!queue || !worker) throw new Error("nodes");

    const add = planCandidateMutation("add a queue", emptyArchitecture(), "interview");
    expect(add.kind).toBe("mutate");
    if (add.kind !== "mutate") throw new Error("add");
    expect(add.calls).toEqual([{ name: "add_component", args: { componentType: "message-queue" } }]);

    const labeled = planCandidateMutation("Add a message queue", emptyArchitecture(), "interview");
    expect(labeled.kind).toBe("mutate");

    const between = planCandidateMutation("Add a queue between Client and API gateway", architecture, "interview");
    expect(between.kind).toBe("mutate");
    if (between.kind !== "mutate") throw new Error("between");
    expect(between.calls).toHaveLength(3);

    const replicas = planCandidateMutation("Set 4 replicas on Background worker", architecture, "interview");
    expect(replicas.kind).toBe("mutate");
    if (replicas.kind !== "mutate") throw new Error("replicas");
    expect(replicas.calls[0]).toMatchObject({ name: "update_component", args: { nodeId: worker.id, replicas: 4 } });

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
  });
});
