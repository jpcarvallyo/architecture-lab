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

type MetricOp = "<=" | ">=" | "=";

interface ParsedMetric {
  metric: string;
  op: MetricOp;
  value: number;
}

function trimPlaces(value: number, places: number): string {
  if (!Number.isFinite(value)) return "Never";
  const rounded = Number(value.toFixed(places));
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(places).replace(/0+$/, "").replace(/\.$/, "");
}

function formatP95Places(ms: number, places: number): string {
  if (ms < 1000) return `${trimPlaces(ms, places)} ms`;
  const seconds = ms / 1000;
  const shownSeconds = Number(seconds.toFixed(places));
  if (shownSeconds < 60) return `${trimPlaces(seconds, places)} s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds - minutes * 60;
  const shownRemainder = Number(remainder.toFixed(places));
  if (shownRemainder === 0) return `${minutes} min`;
  return `${minutes} min ${trimPlaces(remainder, places)} s`;
}

function parseShownP95(shown: string): number | null {
  const minutes = shown.match(/^(\d+) min(?: (\d+(?:\.\d+)?) s)?$/);
  if (minutes) return (Number(minutes[1]) * 60 + Number(minutes[2] ?? 0)) * 1000;
  const seconds = shown.match(/^(\d+(?:\.\d+)?) s$/);
  if (seconds) return Number(seconds[1]) * 1000;
  const millis = shown.match(/^(\d+(?:\.\d+)?) ms$/);
  if (millis) return Number(millis[1]);
  return null;
}

function p95HidesValue(ms: number, shown: string): boolean {
  if (shown === "60 s" || shown.endsWith(" 60 s")) return true;
  const parsed = parseShownP95(shown);
  return parsed === null || Math.abs(parsed - ms) > 1e-6;
}

function formatP95Stable(ms: number): string {
  if (!Number.isFinite(ms)) return "Never";
  for (let places = 1; places <= 6; places += 1) {
    const shown = formatP95Places(ms, places);
    if (!p95HidesValue(ms, shown)) return shown;
  }
  return `${ms} ms`;
}

export function formatP95(ms: number, peer?: number): string {
  const shown = formatP95Stable(ms);
  if (peer === undefined || peer === ms || !Number.isFinite(peer)) return shown;
  if (shown !== formatP95Stable(peer)) return shown;
  return `${ms} ms`;
}

function percentPlaces(value: number, peer: number | undefined, failedApart: boolean): number {
  const pct = value * 100;
  let places = Math.abs(pct - Math.round(pct)) < 1e-8 ? 0 : 1;
  if (peer === undefined || !failedApart) return places;
  const peerPct = peer * 100;
  while (places < 6 && pct.toFixed(places) === peerPct.toFixed(places) && Math.abs(pct - peerPct) > 1e-9) {
    places += 1;
  }
  return places;
}

function formatPercent(value: number, places: number): string {
  const pct = value * 100;
  if (places <= 0) return `${Math.round(pct)}%`;
  return `${pct.toFixed(places).replace(/0+$/, "").replace(/\.$/, "")}%`;
}

function formatNumber(metric: string, value: number, peer?: number, failedApart = false): string {
  if (!Number.isFinite(value)) return "Never";
  if (PERCENT_METRICS.has(metric)) return formatPercent(value, percentPlaces(value, peer, failedApart));
  if (metric === "p95Ms") return formatP95(value, failedApart ? peer : undefined);
  const unit = METRIC_UNITS[metric] ?? "";
  return `${value}${unit}`;
}

function parseMetric(text: string): ParsedMetric | null {
  const match = text.match(/^([A-Za-z0-9]+) (<=|>=|=) (.+)$/);
  if (!match) return null;
  const metric = match[1]!;
  if (!METRIC_NAMES[metric]) return null;
  const op = match[2] as MetricOp;
  const raw = match[3]!;
  const value = raw === "Infinity" ? Number.POSITIVE_INFINITY : Number(raw);
  if (!Number.isFinite(value) && value !== Number.POSITIVE_INFINITY) return null;
  return { metric, op, value };
}

function pairedPlaces(actual: ParsedMetric, expected: ParsedMetric | null): { actual: string; expected: string } {
  const failedApart = Boolean(expected && actual.value !== expected.value);
  return {
    actual: formatNumber(actual.metric, actual.value, expected?.value, failedApart),
    expected: expected ? formatNumber(expected.metric, expected.value, actual.value, failedApart) : "",
  };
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

function limitPhrase(op: MetricOp, formatted: string): string {
  if (op === ">=") return `at least ${formatted}`;
  if (op === "<=") return `at most ${formatted}`;
  return formatted;
}

export function formatCheckValue(check: CheckOutcome): string {
  if (check.actual === "simulation unavailable") return "Simulation unavailable";
  const parsed = parseMetric(check.actual);
  if (!parsed) return architecturePhrase(check).current;
  const expected = parseMetric(check.expected);
  return pairedPlaces(parsed, expected).actual;
}

export function formatCheckLimit(check: CheckOutcome): string {
  const parsed = parseMetric(check.expected);
  if (!parsed) return architecturePhrase(check).limit;
  const actual = parseMetric(check.actual);
  return limitPhrase(parsed.op, pairedPlaces(actual ?? parsed, parsed).expected || formatNumber(parsed.metric, parsed.value));
}

export function formatCheckSummary(check: CheckOutcome): string {
  if (check.actual === "simulation unavailable") return `${check.label}: simulation unavailable`;
  const parsedActual = parseMetric(check.actual);
  const parsedExpected = parseMetric(check.expected);
  if (parsedActual && parsedExpected) {
    const formatted = pairedPlaces(parsedActual, parsedExpected);
    const bound = parsedExpected.op === ">="
      ? `needs at least ${formatted.expected}`
      : `limit ${formatted.expected}`;
    return `${METRIC_NAMES[parsedActual.metric]} ${formatted.actual}, ${bound}`;
  }
  return architecturePhrase(check).current;
}

export function formatCheckBrief(check: CheckOutcome): string {
  if (check.actual === "simulation unavailable" || parseMetric(check.actual)) return formatCheckSummary(check);
  return architecturePhrase(check).brief;
}
