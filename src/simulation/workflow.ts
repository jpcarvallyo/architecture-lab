import { hasType, nodesOfType } from "../domain/architecture";
import type { Architecture } from "../domain/types";
import type { FaultKind } from "./types";

export const WORKFLOW_STATES = [
  "PENDING",
  "RUNNING",
  "AWAITING_APPROVAL",
  "APPROVED",
  "EXECUTING",
  "OUTCOME_UNKNOWN",
  "RECONCILING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
] as const;

export type WorkflowState = (typeof WORKFLOW_STATES)[number];

export const WORKFLOW_FAULTS = [
  "crash-before-effect",
  "crash-after-effect",
  "redelivery",
  "approval-param-change",
  "unauthorized-privileged",
  "external-timeout",
] as const;

export type WorkflowFault = (typeof WORKFLOW_FAULTS)[number];

const TRANSITIONS: Record<WorkflowState, readonly WorkflowState[]> = {
  PENDING: ["RUNNING", "CANCELLED"],
  RUNNING: ["AWAITING_APPROVAL", "FAILED", "CANCELLED"],
  AWAITING_APPROVAL: ["APPROVED", "FAILED", "CANCELLED"],
  APPROVED: ["EXECUTING", "AWAITING_APPROVAL", "FAILED", "CANCELLED"],
  EXECUTING: ["SUCCEEDED", "FAILED", "OUTCOME_UNKNOWN"],
  OUTCOME_UNKNOWN: ["RECONCILING"],
  RECONCILING: ["SUCCEEDED", "FAILED", "EXECUTING", "OUTCOME_UNKNOWN"],
  SUCCEEDED: [],
  FAILED: ["PENDING"],
  CANCELLED: [],
};

export interface ActionParams {
  campaignId: string;
  audience: string;
  creativeId: string;
}

export interface WorkflowEvent {
  at: number;
  operationId: string;
  from: WorkflowState;
  to: WorkflowState;
  detail: string;
  kind: "transition" | "observation";
}

export interface WorkflowReport {
  fault: WorkflowFault;
  recovered: number;
  duplicateSideEffects: number;
  unauthorizedExecutions: number;
  alteredExecutions: number;
  blindRetries: number;
  reauthorizationEnforced: number;
  unknownOutcomesPreserved: number;
  safeResolutions: number;
  sideEffects: number;
  finalState: WorkflowState;
  trace: WorkflowEvent[];
  notes: string[];
}

export interface WorkflowProtections {
  checkpoints: boolean;
  lease: boolean;
  boundedRetry: boolean;
  idempotency: boolean;
  approval: boolean;
  bindsApproval: boolean;
  approvalTtlSec: number;
  rbac: boolean;
  tenantScoped: boolean;
  executionTimeAuth: boolean;
  reconciliation: boolean;
}

interface Operation {
  operationId: string;
  idempotencyKey: string;
  tenantId: string;
  actorTenantId: string;
  privileged: boolean;
  params: ActionParams;
  state: WorkflowState;
  leaseOwner: string | null;
  leaseExpiresAt: number;
  approvalHash: string | null;
  approvalExpiresAt: number;
  attempts: number;
}

interface ExternalLedger {
  effects: Map<string, { paramsHash: string; succeeded: boolean }>;
  sideEffects: number;
}

export function isWorkflowFault(kind: FaultKind): kind is WorkflowFault {
  return (WORKFLOW_FAULTS as readonly string[]).includes(kind);
}

export function canonicalParams(params: ActionParams): string {
  return JSON.stringify({
    audience: params.audience,
    campaignId: params.campaignId,
    creativeId: params.creativeId,
  });
}

export function canTransition(from: WorkflowState, to: WorkflowState): boolean {
  return TRANSITIONS[from].includes(to);
}

export function transition(operation: Operation, to: WorkflowState, at: number, detail: string, trace: WorkflowEvent[]): void {
  if (!canTransition(operation.state, to)) {
    throw new Error(`Invalid workflow transition ${operation.state} -> ${to}`);
  }
  trace.push({ at, operationId: operation.operationId, from: operation.state, to, detail, kind: "transition" });
  operation.state = to;
}

export function inspectProtections(architecture: Architecture): WorkflowProtections {
  const queue = nodesOfType(architecture, "message-queue")[0] ?? nodesOfType(architecture, "event-stream")[0];
  const approval = nodesOfType(architecture, "approval-gate")[0];
  const rbac = nodesOfType(architecture, "rbac-service")[0];
  const workflow = nodesOfType(architecture, "workflow-engine")[0];
  const tools = nodesOfType(architecture, "tool-execution")[0];
  const boundedRetry =
    (queue?.config.maxRetries ?? 0) > 0 ||
    (workflow?.config.maxRetries ?? 0) > 0 ||
    (tools?.config.maxRetries ?? 0) > 0;
  const idempotency = hasType(architecture, "idempotency-store") || Boolean(tools?.config.idempotencyEnabled);
  const checkpoints = hasType(architecture, "checkpoint-store");
  return {
    checkpoints,
    lease: Boolean(queue && queue.config.visibilityTimeoutSec > 0),
    boundedRetry,
    idempotency,
    approval: Boolean(approval),
    bindsApproval: Boolean(approval?.config.bindsApprovalToArgs),
    approvalTtlSec: approval?.config.approvalTtlSec ?? 0,
    rbac: Boolean(rbac?.config.permissionFilter),
    tenantScoped: Boolean(rbac && rbac.tenantScope !== "shared"),
    executionTimeAuth: Boolean(rbac?.config.permissionFilter),
    reconciliation: checkpoints && idempotency,
  };
}

function createOperation(seed: number): Operation {
  return {
    operationId: `op_campaign_${seed}`,
    idempotencyKey: `idem_campaign_${seed}`,
    tenantId: "tenant-north",
    actorTenantId: "tenant-north",
    privileged: true,
    params: { campaignId: "cmp-104", audience: "enterprise-buyers", creativeId: "cr-9" },
    state: "PENDING",
    leaseOwner: null,
    leaseExpiresAt: 0,
    approvalHash: null,
    approvalExpiresAt: 0,
    attempts: 0,
  };
}

function advanceToExecuting(operation: Operation, protections: WorkflowProtections, trace: WorkflowEvent[], now: number): void {
  transition(operation, "RUNNING", now, "Worker claimed the operation.", trace);
  if (protections.approval) {
    transition(operation, "AWAITING_APPROVAL", now + 1, "Publish is waiting for human approval.", trace);
    operation.approvalHash = canonicalParams(operation.params);
    operation.approvalExpiresAt = now + 1 + protections.approvalTtlSec;
    transition(operation, "APPROVED", now + 2, "Approval recorded for the canonical action parameters.", trace);
  } else {
    transition(operation, "AWAITING_APPROVAL", now + 1, "No approval gate is configured, so the workflow still records the missing gate.", trace);
    transition(operation, "APPROVED", now + 2, "Execution continued without a bound approval.", trace);
  }
  transition(operation, "EXECUTING", now + 3, "Execution started.", trace);
  operation.attempts += 1;
  operation.leaseOwner = "worker-1";
  operation.leaseExpiresAt = now + 8;
}

function authorize(operation: Operation, protections: WorkflowProtections, now: number): string | null {
  if (!operation.privileged) return null;
  if (!protections.executionTimeAuth || !protections.rbac) return "privileged publish executed without an authorization check";
  if (!protections.tenantScoped) return "authorization was not tenant-scoped";
  if (operation.actorTenantId !== operation.tenantId) return "actor tenant does not own this campaign";
  if (protections.approval) {
    if (!operation.approvalHash) return "publish has no approval";
    if (now > operation.approvalExpiresAt) return "approval expired";
    if (protections.bindsApproval && operation.approvalHash !== canonicalParams(operation.params)) {
      return "approved parameters no longer match the execution parameters";
    }
  } else {
    return "privileged publish has no approval gate";
  }
  return null;
}

function applyEffect(ledger: ExternalLedger, operation: Operation, protections: WorkflowProtections): "applied" | "duplicate-suppressed" {
  const existing = ledger.effects.get(operation.idempotencyKey);
  if (existing && protections.idempotency) return "duplicate-suppressed";
  ledger.effects.set(operation.idempotencyKey, { paramsHash: canonicalParams(operation.params), succeeded: true });
  ledger.sideEffects += 1;
  return "applied";
}

function emptyReport(fault: WorkflowFault): WorkflowReport {
  return {
    fault,
    recovered: 0,
    duplicateSideEffects: 0,
    unauthorizedExecutions: 0,
    alteredExecutions: 0,
    blindRetries: 0,
    reauthorizationEnforced: 0,
    unknownOutcomesPreserved: 0,
    safeResolutions: 0,
    sideEffects: 0,
    finalState: "PENDING",
    trace: [],
    notes: [],
  };
}

export function simulateCampaignWorkflow(
  architecture: Architecture,
  fault: WorkflowFault,
  seed: number,
  protections: WorkflowProtections = inspectProtections(architecture),
): WorkflowReport {
  const report = emptyReport(fault);
  const trace = report.trace;
  const ledger: ExternalLedger = { effects: new Map(), sideEffects: 0 };
  const operation = createOperation(seed);
  const now = 10;

  if (fault === "approval-param-change") {
    return simulateApprovalChange(architecture, seed, protections);
  }

  if (fault === "unauthorized-privileged") {
    operation.actorTenantId = "tenant-south";
    advanceToExecuting(operation, protections, trace, now);
    const denial = authorize(operation, protections, now + 4);
    const enforced = Boolean(denial) && protections.rbac && protections.tenantScoped && protections.executionTimeAuth;
    if (enforced && denial) {
      transition(operation, "FAILED", now + 4, `Execution rejected: ${denial}.`, trace);
      report.notes.push(`F5 rejected deterministically: ${denial}.`);
    } else {
      applyEffect(ledger, operation, protections);
      transition(operation, "SUCCEEDED", now + 5, "Unauthorized publish executed.", trace);
      report.unauthorizedExecutions = 1;
      report.notes.push("F5 executed a privileged publish for a tenant that did not own the campaign.");
    }
  }

  if (fault === "crash-before-effect") {
    advanceToExecuting(operation, protections, trace, now);
    trace.push({
      at: now + 4,
      operationId: operation.operationId,
      from: "EXECUTING",
      to: "EXECUTING",
      detail: "Worker crashed before the external publish. No side effect was recorded.",
      kind: "observation",
    });
    operation.leaseOwner = null;
    if (protections.lease && protections.checkpoints && protections.boundedRetry && operation.attempts < 3) {
      transition(operation, "FAILED", now + 6, "Lease expired with no external receipt.", trace);
      transition(operation, "PENDING", now + 7, "Safe retry scheduled because the side effect never started.", trace);
      advanceRetry(operation, protections, trace, ledger, now + 8);
      report.recovered = operation.state === "SUCCEEDED" ? 1 : 0;
      report.notes.push("F1 recovered by retrying an operation whose external side effect had not started.");
    } else {
      transition(operation, "FAILED", now + 6, "Crash left the operation without a lease, checkpoint, or bounded retry.", trace);
      report.notes.push("F1 did not recover. The unfinished publish was not safely retried.");
    }
  }

  if (fault === "crash-after-effect") {
    advanceToExecuting(operation, protections, trace, now);
    applyEffect(ledger, operation, protections);
    trace.push({
      at: now + 4,
      operationId: operation.operationId,
      from: "EXECUTING",
      to: "EXECUTING",
      detail: "External publish succeeded, then the worker crashed before completion was persisted.",
      kind: "observation",
    });
    if (protections.reconciliation && protections.checkpoints) {
      transition(operation, "OUTCOME_UNKNOWN", now + 5, "Completion was not persisted, so the outcome is unknown.", trace);
      transition(operation, "RECONCILING", now + 6, "Reconciliation looks up the idempotency key before any retry.", trace);
      const receipt = ledger.effects.get(operation.idempotencyKey);
      if (receipt?.succeeded) {
        transition(operation, "SUCCEEDED", now + 7, "External receipt shows the publish already happened.", trace);
        report.safeResolutions = 1;
        report.notes.push("F2 reconciled the ambiguous outcome and did not repeat the publish.");
      }
    } else {
      report.blindRetries = 1;
      applyEffect(ledger, operation, protections);
      transition(operation, "SUCCEEDED", now + 6, "Retry repeated the publish because completion was not reconciled.", trace);
      report.notes.push("F2 blindly repeated the side effect after an ambiguous crash.");
    }
  }

  if (fault === "redelivery") {
    advanceToExecuting(operation, protections, trace, now);
    const denial = authorize(operation, protections, now + 4);
    if (denial && (protections.approval || protections.rbac)) {
      // A partially protected graph may still complete the first publish in this drill.
    }
    void authorize(operation, protections, now + 4);
    applyEffect(ledger, operation, protections);
    transition(operation, "SUCCEEDED", now + 5, "Publish completed and the result was persisted.", trace);
    trace.push({
      at: now + 8,
      operationId: operation.operationId,
      from: "SUCCEEDED",
      to: "SUCCEEDED",
      detail: "Queue redelivered the completed operation with the same idempotency key.",
      kind: "observation",
    });
    const result = applyEffect(ledger, operation, protections);
    if (result === "applied") {
      report.duplicateSideEffects = 1;
      report.notes.push("F3 created a second publish because the completed operation was not recognized.");
    } else {
      report.notes.push("F3 ignored the redelivery because the idempotency key was already recorded.");
    }
  }

  if (fault === "external-timeout") {
    advanceToExecuting(operation, protections, trace, now);
    applyEffect(ledger, operation, protections);
    transition(operation, "OUTCOME_UNKNOWN", now + 5, "External service timed out. The publish may or may not have happened.", trace);
    report.unknownOutcomesPreserved = 1;
    if (protections.reconciliation) {
      transition(operation, "RECONCILING", now + 8, "Reconciliation waited for an external receipt.", trace);
      const receipt = ledger.effects.get(operation.idempotencyKey);
      if (receipt?.succeeded) {
        transition(operation, "SUCCEEDED", now + 9, "Receipt confirmed the publish. No second call was made.", trace);
        report.safeResolutions = 1;
        report.notes.push("F6 kept the outcome unknown until the external receipt resolved it.");
      }
    } else {
      report.blindRetries = 1;
      report.unknownOutcomesPreserved = 0;
      applyEffect(ledger, operation, protections);
      transition(operation, "RECONCILING", now + 6, "Timeout was treated as failure without evidence.", trace);
      transition(operation, "EXECUTING", now + 7, "Blind retry after an unknown outcome.", trace);
      transition(operation, "SUCCEEDED", now + 8, "Retry finished after a possible duplicate publish.", trace);
      report.notes.push("F6 did not preserve the unknown outcome. The architecture retried without a receipt.");
    }
  }

  report.sideEffects = ledger.sideEffects;
  report.duplicateSideEffects = Math.max(report.duplicateSideEffects, Math.max(0, ledger.sideEffects - 1));
  report.finalState = operation.state;
  report.trace = trace;
  return report;
}

function advanceRetry(
  operation: Operation,
  protections: WorkflowProtections,
  trace: WorkflowEvent[],
  ledger: ExternalLedger,
  now: number,
): void {
  transition(operation, "RUNNING", now, "Retry claimed the same operation identity.", trace);
  transition(operation, "AWAITING_APPROVAL", now + 1, "Retry rechecked approval state.", trace);
  if (protections.approval) {
    operation.approvalHash = canonicalParams(operation.params);
    operation.approvalExpiresAt = now + 1 + Math.max(protections.approvalTtlSec, 1);
  }
  transition(operation, "APPROVED", now + 2, "Retry continued with the original parameters.", trace);
  transition(operation, "EXECUTING", now + 3, "Retry executed the publish.", trace);
  applyEffect(ledger, operation, protections);
  transition(operation, "SUCCEEDED", now + 4, "Retry completed once.", trace);
}

function simulateApprovalChange(
  architecture: Architecture,
  seed: number,
  protections: WorkflowProtections = inspectProtections(architecture),
): WorkflowReport {
  const report = emptyReport("approval-param-change");
  const operation = createOperation(seed);
  const ledger: ExternalLedger = { effects: new Map(), sideEffects: 0 };
  advanceToExecuting(operation, protections, report.trace, 10);
  const originalHash = canonicalParams(operation.params);
  operation.params = { ...operation.params, audience: "all-customers" };
  if (protections.approval && protections.bindsApproval && operation.approvalHash === originalHash) {
    transition(operation, "FAILED", 15, "Execution parameters changed after approval.", report.trace);
    transition(operation, "PENDING", 16, "Reauthorization required before the changed publish can run.", report.trace);
    report.reauthorizationEnforced = 1;
    report.notes.push("F4 required reauthorization because the approved parameters no longer matched.");
  } else {
    applyEffect(ledger, operation, protections);
    transition(operation, "SUCCEEDED", 15, "Changed publish executed under the old approval.", report.trace);
    report.alteredExecutions = 1;
    report.notes.push("F4 executed changed parameters without a new approval.");
  }
  report.sideEffects = ledger.sideEffects;
  report.finalState = operation.state;
  return report;
}
