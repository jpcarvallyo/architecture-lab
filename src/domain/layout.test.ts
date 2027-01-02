import { describe, expect, it } from "vitest";
import { emptyArchitecture } from "./architecture";
import { applyCommand } from "./commands";
import { activityFromCommit } from "./activity";
import { CLEANUP_COLUMN, CLEANUP_ORIGIN, CLEANUP_ROW, cleanArchitectureLayout } from "./layout";

describe("diagram cleanup", () => {
  it("places a request path in columns and leaves connections unchanged", () => {
    let architecture = emptyArchitecture();
    const client = applyCommand(architecture, { type: "add_component", componentType: "client", position: { x: 420, y: 260 } });
    architecture = client.architecture;
    const worker = applyCommand(architecture, { type: "add_component", componentType: "worker", position: { x: 40, y: 20 } });
    architecture = worker.architecture;
    const database = applyCommand(architecture, { type: "add_component", componentType: "postgres", position: { x: 180, y: 300 } });
    architecture = database.architecture;
    architecture = applyCommand(architecture, { type: "connect_components", sourceId: client.createdId!, targetId: worker.createdId! }).architecture;
    architecture = applyCommand(architecture, { type: "connect_components", sourceId: worker.createdId!, targetId: database.createdId! }).architecture;

    const cleaned = cleanArchitectureLayout(architecture);
    const byId = new Map(cleaned.nodes.map((node) => [node.id, node]));
    expect(byId.get(client.createdId!)?.position).toEqual(CLEANUP_ORIGIN);
    expect(byId.get(worker.createdId!)?.position).toEqual({ x: CLEANUP_ORIGIN.x + CLEANUP_COLUMN, y: CLEANUP_ORIGIN.y });
    expect(byId.get(database.createdId!)?.position).toEqual({ x: CLEANUP_ORIGIN.x + CLEANUP_COLUMN * 2, y: CLEANUP_ORIGIN.y });
    expect(cleaned.edges).toEqual(architecture.edges);
    expect(cleaned.nodes.map((node) => node.config)).toEqual(architecture.nodes.map((node) => node.config));
    expect(activityFromCommit({ before: architecture, after: cleaned, source: "candidate", kind: "mutation" })).toBeNull();
  });

  it("keeps the current vertical order inside a column", () => {
    let architecture = emptyArchitecture();
    const client = applyCommand(architecture, { type: "add_component", componentType: "client", position: { x: 10, y: 10 } });
    architecture = client.architecture;
    const lower = applyCommand(architecture, { type: "add_component", componentType: "worker", label: "Lower worker", position: { x: 300, y: 220 } });
    architecture = lower.architecture;
    const upper = applyCommand(architecture, { type: "add_component", componentType: "worker", label: "Upper worker", position: { x: 280, y: 40 } });
    architecture = upper.architecture;
    architecture = applyCommand(architecture, { type: "connect_components", sourceId: client.createdId!, targetId: lower.createdId! }).architecture;
    architecture = applyCommand(architecture, { type: "connect_components", sourceId: client.createdId!, targetId: upper.createdId! }).architecture;

    const cleaned = cleanArchitectureLayout(architecture);
    const upperNode = cleaned.nodes.find((node) => node.id === upper.createdId);
    const lowerNode = cleaned.nodes.find((node) => node.id === lower.createdId);
    expect(upperNode?.position.y).toBe(CLEANUP_ORIGIN.y);
    expect(lowerNode?.position.y).toBe(CLEANUP_ORIGIN.y + CLEANUP_ROW);
    expect(upperNode?.position.x).toBe(lowerNode?.position.x);
  });

  it("puts components that share a parent on separate rows", () => {
    let architecture = emptyArchitecture();
    const client = applyCommand(architecture, { type: "add_component", componentType: "client", position: { x: 10, y: 10 } });
    architecture = client.architecture;
    const harness = applyCommand(architecture, { type: "add_component", componentType: "agent-harness", position: { x: 180, y: 10 } });
    architecture = harness.architecture;
    const llm = applyCommand(architecture, { type: "add_component", componentType: "llm-provider", position: { x: 360, y: 10 } });
    architecture = llm.architecture;
    const tools = applyCommand(architecture, { type: "add_component", componentType: "tool-execution", position: { x: 540, y: 10 } });
    architecture = tools.architecture;
    architecture = applyCommand(architecture, { type: "connect_components", sourceId: client.createdId!, targetId: harness.createdId! }).architecture;
    architecture = applyCommand(architecture, { type: "connect_components", sourceId: harness.createdId!, targetId: llm.createdId! }).architecture;
    architecture = applyCommand(architecture, { type: "connect_components", sourceId: harness.createdId!, targetId: tools.createdId! }).architecture;

    const cleaned = cleanArchitectureLayout(architecture);
    const llmNode = cleaned.nodes.find((node) => node.id === llm.createdId);
    const toolsNode = cleaned.nodes.find((node) => node.id === tools.createdId);
    expect(llmNode?.position.y).not.toBe(toolsNode?.position.y);
    expect(cleaned.edges).toEqual(architecture.edges);
  });

  it("returns the same architecture when the diagram is already clean", () => {
    let architecture = emptyArchitecture();
    architecture = applyCommand(architecture, { type: "add_component", componentType: "client", position: CLEANUP_ORIGIN }).architecture;
    expect(cleanArchitectureLayout(architecture)).toBe(architecture);
  });
});
