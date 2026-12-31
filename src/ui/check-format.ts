import { catalogEntry } from "../domain/catalog";
import type { ComponentType } from "../domain/types";
import type { CheckOutcome } from "../grading/evaluate";

const PERCENT_METRICS = new Set([
  "errorRate",
  "availability",
  "mainThreadUtilization",
  "lightTenantCompletion",
]);

const METRIC_NAMES: Record<string, string> = {
  throughput: "Throughput",
  p95Ms: "p95",
  errorRate: "Error rate",
  availability: "Availability",
  duplicateSideEffects: "Duplicate publishes",
  unauthorizedExecutions: "Unauthorized executions",
  contextOverflows: "Context overflows",
  droppedFrames: "Dropped frames",
  mainThreadUtilization: "Main thread",
  dataLoss: "Lost documents",
  queueDepthPeak: "Peak queue depth",
  recoverySec: "Recovery",
  lightTenantCompletion: "Light tenant completion",
  workflowRecovered: "Recovered workflows",
  blindRetries: "Blind retries",
  alteredExecutions: "Altered executions",
  reauthorizationEnforced: "Reauthorization",
  unknownOutcomesPreserved: "Unknown outcomes kept",
  safeResolutions: "Safe resolutions",
};

const METRIC_UNITS: Record<string, string> = {
  throughput: "/s",
  p95Ms: " ms",
  recoverySec: "s",
};

function formatNumber(metric: string, value: number): string {
  if (!Number.isFinite(value)) return "Never";
  if (PERCENT_METRICS.has(metric)) return `${Math.round(value * 100)}%`;
  const unit = METRIC_UNITS[metric] ?? "";
  return `${value}${unit}`;
}

function parseMetric(text: string): { metric: string; value: number } | null {
  const match = text.match(/^([A-Za-z0-9]+) (?:<=|>=|=) (.+)$/);
  if (!match) return null;
  const metric = match[1]!;
  if (!METRIC_NAMES[metric]) return null;
  const raw = match[2]!;
  const value = raw === "Infinity" ? Number.POSITIVE_INFINITY : Number(raw);
  if (!Number.isFinite(value) && value !== Number.POSITIVE_INFINITY) return null;
  return { metric, value };
}

function typeLabels(spec: string): string[] {
  return spec.split(",").map((item) => item.trim()).filter(Boolean).map((type) => {
    try {
      return catalogEntry(type as ComponentType).label;
    } catch {
      return type;
    }
  });
}

function architecturePhrase(check: CheckOutcome): { current: string; limit: string; brief: string } {
  const anyOf = check.expected.match(/^one of: (.+)$/);
  const allOf = check.expected.match(/^all of: (.+)$/);
  const labels = typeLabels((anyOf?.[1] ?? allOf?.[1] ?? "").trim());
  const named = labels.length > 0 ? labels.join(anyOf ? " or " : " and ") : check.label;
  if (check.passed || check.actual === "constraint satisfied") {
    return { current: `${named} present`, limit: named, brief: named };
  }
  if (labels.length === 1) {
    return {
      current: `${labels[0]} missing`,
      limit: labels[0]!,
      brief: `No ${labels[0]}.`,
    };
  }
  return {
    current: `${named} missing`,
    limit: named,
    brief: `No ${named}.`,
  };
}

export function formatCheckValue(check: CheckOutcome): string {
  const parsed = parseMetric(check.actual);
  if (parsed) return `${METRIC_NAMES[parsed.metric]} ${formatNumber(parsed.metric, parsed.value)}`;
  return architecturePhrase(check).current;
}

export function formatCheckLimit(check: CheckOutcome): string {
  const parsed = parseMetric(check.expected);
  if (parsed) return formatNumber(parsed.metric, parsed.value);
  return architecturePhrase(check).limit;
}

export function formatCheckSummary(check: CheckOutcome): string {
  const parsedActual = parseMetric(check.actual);
  const parsedExpected = parseMetric(check.expected);
  if (parsedActual && parsedExpected) {
    return `${METRIC_NAMES[parsedActual.metric]} ${formatNumber(parsedActual.metric, parsedActual.value)}, limit ${formatNumber(parsedExpected.metric, parsedExpected.value)}`;
  }
  return architecturePhrase(check).current;
}

export function formatCheckBrief(check: CheckOutcome): string {
  if (parseMetric(check.actual)) return formatCheckSummary(check);
  return architecturePhrase(check).brief;
}
