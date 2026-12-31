import { describe, expect, it } from "vitest";
import { applyCommand } from "./commands";
import { emptyArchitecture } from "./architecture";
import { canConnect, connectionRole } from "./connections";
import { COMPONENT_TYPES } from "./types";

describe("connection rules", () => {
  it("assigns a role to every catalog component", () => {
    for (const type of COMPONENT_TYPES) {
      expect(connectionRole(type)).toBeTruthy();
    }
  });

  it("allows the document-processing teaching path and rejects a client talking to the database", () => {
    expect(canConnect("client", "api-gateway")).toBe(true);
    expect(canConnect("api-gateway", "message-queue")).toBe(true);
    expect(canConnect("message-queue", "worker")).toBe(true);
    expect(canConnect("worker", "postgres")).toBe(true);
    expect(canConnect("client", "postgres")).toBe(false);
    expect(canConnect("browser-client", "postgres")).toBe(false);
    expect(canConnect("message-queue", "postgres")).toBe(false);
    expect(canConnect("postgres", "client")).toBe(false);
  });

  it("keeps unsafe campaign and frontend graphs drawable", () => {
    expect(canConnect("agent-harness", "tool-execution")).toBe(true);
    expect(canConnect("message-queue", "workflow-engine")).toBe(true);
    expect(canConnect("workflow-engine", "approval-gate")).toBe(true);
    expect(canConnect("approval-gate", "rbac-service")).toBe(true);
    expect(canConnect("rbac-service", "tool-execution")).toBe(true);
    expect(canConnect("browser-client", "react-app")).toBe(true);
    expect(canConnect("react-app", "global-store")).toBe(true);
  });

  it("rejects the invalid pair through the architecture command", () => {
    let architecture = emptyArchitecture();
    const client = applyCommand(architecture, { type: "add_component", componentType: "client" });
    architecture = client.architecture;
    const database = applyCommand(architecture, { type: "add_component", componentType: "postgres" });
    const linked = applyCommand(database.architecture, {
      type: "connect_components",
      sourceId: client.createdId!,
      targetId: database.createdId!,
    });
    expect(linked.ok).toBe(false);
    expect(linked.error).toContain("Client cannot connect to PostgreSQL");
    expect(linked.error).toContain("Client can connect to");
    expect(linked.error).toContain("data store");
    expect(linked.architecture.edges).toHaveLength(0);
  });
});
