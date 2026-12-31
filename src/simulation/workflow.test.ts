import { describe, expect, it } from "vitest";
import { buildGraph } from "./test-graph";
import { canTransition, simulateCampaignWorkflow, transition } from "./workflow";

function protectedArchitecture(tenantScope = "tenant-north") {
  const architecture = buildGraph(
    [
      { key: "queue", type: "message-queue", config: { visibilityTimeoutSec: 30, maxRetries: 3 } },
      { key: "workflow", type: "workflow-engine", config: { maxRetries: 3, checkpointEnabled: true } },
      { key: "checkpoint", type: "checkpoint-store" },
      { key: "idem", type: "idempotency-store" },
      { key: "approval", type: "approval-gate", config: { bindsApprovalToArgs: true, approvalTtlSec: 900 } },
      { key: "rbac", type: "rbac-service", config: { permissionFilter: true } },
      { key: "tools", type: "tool-execution" },
    ],
    [
      ["queue", "workflow"],
      ["workflow", "checkpoint"],
      ["workflow", "approval"],
      ["approval", "rbac"],
      ["rbac", "tools"],
      ["tools", "idem"],
    ],
  );
  const rbac = architecture.nodes.find((node) => node.type === "rbac-service");
  if (rbac) rbac.tenantScope = tenantScope;
  return architecture;
}

function bareArchitecture() {
  return buildGraph(
    [
      { key: "agent", type: "agent-harness" },
      { key: "tools", type: "tool-execution" },
    ],
    [["agent", "tools"]],
  );
}

describe("campaign workflow", () => {
  it("rejects an invalid state transition", () => {
    expect(canTransition("PENDING", "SUCCEEDED")).toBe(false);
    expect(() =>
      transition(
        {
          operationId: "op",
          idempotencyKey: "idem",
          tenantId: "tenant-north",
          actorTenantId: "tenant-north",
          privileged: true,
          params: { campaignId: "c", audience: "a", creativeId: "r" },
          state: "PENDING",
          leaseOwner: null,
          leaseExpiresAt: 0,
          approvalHash: null,
          approvalExpiresAt: 0,
          attempts: 0,
        },
        "SUCCEEDED",
        1,
        "skip",
        [],
      ),
    ).toThrow(/Invalid workflow transition/);
    const safe = simulateCampaignWorkflow(protectedArchitecture(), "crash-after-effect", 3);
    for (const event of safe.trace) {
      if (event.kind === "transition") expect(canTransition(event.from, event.to)).toBe(true);
    }
  });

  it("recovers F1 with a safe retry and fails without lease and checkpoint", () => {
    expect(simulateCampaignWorkflow(protectedArchitecture(), "crash-before-effect", 3).recovered).toBe(1);
    expect(simulateCampaignWorkflow(bareArchitecture(), "crash-before-effect", 3).recovered).toBe(0);
  });

  it("reconciles F2 instead of repeating the side effect", () => {
    const safe = simulateCampaignWorkflow(protectedArchitecture(), "crash-after-effect", 3);
    const unsafe = simulateCampaignWorkflow(bareArchitecture(), "crash-after-effect", 3);
    expect(safe.blindRetries).toBe(0);
    expect(safe.duplicateSideEffects).toBe(0);
    expect(safe.safeResolutions).toBe(1);
    expect(safe.trace.some((event) => event.to === "RECONCILING")).toBe(true);
    expect(unsafe.blindRetries).toBe(1);
    expect(unsafe.duplicateSideEffects).toBeGreaterThan(0);
  });

  it("does not duplicate a redelivered completed operation when idempotency is configured", () => {
    expect(simulateCampaignWorkflow(protectedArchitecture(), "redelivery", 3).duplicateSideEffects).toBe(0);
    expect(simulateCampaignWorkflow(bareArchitecture(), "redelivery", 3).duplicateSideEffects).toBeGreaterThan(0);
  });

  it("requires reauthorization when approved parameters change", () => {
    const safe = simulateCampaignWorkflow(protectedArchitecture(), "approval-param-change", 3);
    const loose = protectedArchitecture();
    const gate = loose.nodes.find((node) => node.type === "approval-gate");
    if (gate) gate.config.bindsApprovalToArgs = false;
    expect(safe.reauthorizationEnforced).toBe(1);
    expect(safe.alteredExecutions).toBe(0);
    expect(simulateCampaignWorkflow(loose, "approval-param-change", 3).alteredExecutions).toBe(1);
  });

  it("rejects an unauthorized privileged operation when tenant authority is enforced", () => {
    expect(simulateCampaignWorkflow(protectedArchitecture(), "unauthorized-privileged", 3).unauthorizedExecutions).toBe(0);
    expect(simulateCampaignWorkflow(protectedArchitecture("shared"), "unauthorized-privileged", 3).unauthorizedExecutions).toBe(1);
    expect(simulateCampaignWorkflow(bareArchitecture(), "unauthorized-privileged", 3).unauthorizedExecutions).toBe(1);
  });

  it("preserves an unknown timeout outcome until reconciliation can resolve it", () => {
    const safe = simulateCampaignWorkflow(protectedArchitecture(), "external-timeout", 3);
    const unsafe = simulateCampaignWorkflow(bareArchitecture(), "external-timeout", 3);
    expect(safe.unknownOutcomesPreserved).toBe(1);
    expect(safe.safeResolutions).toBe(1);
    expect(safe.duplicateSideEffects).toBe(0);
    expect(unsafe.unknownOutcomesPreserved).toBe(0);
    expect(unsafe.blindRetries).toBe(1);
  });

  it("returns the same workflow report for the same architecture and seed", () => {
    const architecture = protectedArchitecture();
    expect(simulateCampaignWorkflow(architecture, "crash-after-effect", 11)).toEqual(
      simulateCampaignWorkflow(architecture, "crash-after-effect", 11),
    );
  });
});
