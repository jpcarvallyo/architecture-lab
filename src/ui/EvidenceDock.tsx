import { Play } from "lucide-react";
import { Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Justification } from "../grading/grade";
import type { TestOutcome } from "../grading/evaluate";
import type { Scenario } from "../scenarios/types";
import { useLabStore } from "../store/lab-store";
import { checkLimitStaysOnOneLine, formatCheckLimit, formatCheckValue, formatP95 } from "./check-format";
import { visibleSelectedTestName } from "./phase3-presentation";
import { architectureForExplanation, chartDisplayValue, chartSeries, chartUsesSeconds, describeOutcome, displayMetric, nothingToSimulate, nothingToSimulateMessage, visibleCheckNote, visibleDiagnosticDetail, type EvidenceFreshness } from "./workspace-evidence";

const JUSTIFICATION_FIELDS = [
  ["requirements", "What were the most important requirements?"],
  ["constraints", "What constraints drove your architecture?"],
  ["choices", "Why did you choose these components?"],
  ["alternatives", "What alternatives did you consider?"],
  ["tradeoffs", "What trade-offs did you accept?"],
  ["evidence", "What evidence demonstrates that the design works?"],
  ["reconsider", "What would cause you to reconsider your design?"],
  ["unresolved", "What remains unresolved?"],
] as const;

export function EvidenceDock({
  scenario,
  active,
  previous,
  selectedTestId,
  freshness,
  evidenceStale,
  diagnosisHidden,
  justificationOpen,
  onJustificationOpen,
  onRequestSubmit,
  submitReady,
}: {
  scenario: Scenario | null;
  active: TestOutcome | undefined;
  previous: TestOutcome | undefined;
  selectedTestId: string | null;
  freshness: EvidenceFreshness;
  evidenceStale: boolean;
  diagnosisHidden: boolean;
  justificationOpen: boolean;
  onJustificationOpen: (open: boolean) => void;
  onRequestSubmit: () => void;
  submitReady: boolean;
}) {
  const store = useLabStore();
  const publicTests = scenario?.publicTests ?? [];
  const testedArchitecture = active
    ? architectureForExplanation(store.architecture, store.testedArchitectures[active.testId], freshness === "current")
    : undefined;
  const described = active && scenario
    ? describeOutcome(active, scenario, diagnosisHidden, testedArchitecture)
    : null;
  const emptyMessage = active ? nothingToSimulateMessage(active, testedArchitecture) : null;
  const emptyRun = emptyMessage !== null;
  const selectedName = visibleSelectedTestName(selectedTestId, scenario, Boolean(store.report)) ?? "Selected test";
  const test = scenario?.publicTests.find((item) => item.id === active?.testId)
    ?? (store.report ? scenario?.hiddenTests.find((item) => item.id === active?.testId) : undefined);
  const p95Limit = test?.checks.find((check) => check.metric === "p95Ms")?.value;
  const chart = chartSeries(active?.simulation?.timeline ?? [], previous?.simulation?.timeline ?? []);
  const chartSeconds = chartUsesSeconds([
    ...chart.map((point) => point.p95Ms),
    ...chart.flatMap((point) => point.previous === undefined ? [] : [point.previous]),
  ]);
  const chartUnit = chartSeconds ? "s" : "ms";
  const chartData = chart.map((point) => ({
    t: point.t,
    p95Ms: chartDisplayValue(point.p95Ms, chartSeconds),
    previous: point.previous === undefined ? undefined : chartDisplayValue(point.previous, chartSeconds),
  }));
  const chartLimit = typeof p95Limit === "number" ? chartDisplayValue(p95Limit, chartSeconds) : undefined;
  const frontend = scenario?.track === "frontend";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center border-b border-border">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto px-3 py-2">
        {publicTests.map((item) => {
          const result = store.results.find((entry) => entry.testId === item.id);
          const state = !result || nothingToSimulate(result) ? "Not run" : result.passed ? "Passed" : "Failed";
          const selected = (store.activeResultId ?? active?.testId) === item.id;
          return (
            <div key={item.id} className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid={`test-tab-${item.id}`}
                aria-pressed={selected}
                className={`rounded-md px-2 py-1 text-xs ${selected ? "bg-muted font-medium text-foreground ring-1 ring-border" : "text-muted-foreground"} ${state === "Failed" ? "text-fail" : ""}`}
                onClick={() => store.selectResult(item.id)}
              >
                {item.name} {state}
              </button>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={`Run ${item.name}`}
                data-testid={`run-${item.id}`}
                onClick={() => store.runTest(item.id)}
              >
                <Play className="size-3" aria-hidden />
              </Button>
            </div>
          );
        })}
        {store.report && scenario?.hiddenTests.map((item) => (
          <div key={item.id} className="flex shrink-0 items-center gap-1">
            <span className="text-xs text-muted-foreground">{item.name}</span>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`Run ${item.name}`}
              data-testid={`run-${item.id}`}
              onClick={() => store.runTest(item.id)}
            >
              <Play className="size-3" aria-hidden />
            </Button>
          </div>
        ))}
        </div>
        <Button size="sm" className="mr-3 shrink-0" data-testid="run-all-public" onClick={() => store.runAllPublicTests()}>
          Run all tests
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
        <p className="text-[11px] text-muted-foreground">Simulated workload. These numbers are teaching estimates.</p>
        {selectedTestId && !active && (
          <p className="mt-2 text-sm" data-testid="unrun-selection">{selectedName} has not been run.</p>
        )}
        {freshness !== "current" && active && (
          <div className="mt-2" data-testid="result-stale">
            <p className="text-[15px] font-medium">{active.name} results are from rev {active.simulation?.architectureRevision ?? "an earlier run"}</p>
            <p className="text-xs text-load">Out of date</p>
            <p className="text-xs text-muted-foreground">The design has changed since this run. Run the tests again to see what your change did.</p>
          </div>
        )}
        {active && described && !justificationOpen && (
          <div className="mt-2 grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]">
            <div>
              <p className="flex min-w-0 items-baseline gap-2">
                <span className={`text-[15px] font-medium ${emptyRun ? "text-muted-foreground" : active.passed ? "text-foreground" : "text-fail"}`} data-testid="test-outcome">
                  {emptyRun ? emptyMessage : `${active.passed ? "Passed" : "Failed"}: ${active.name}`}
                </span>
                {!emptyRun && active.simulation && (
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">rev {active.simulation.architectureRevision}</span>
                )}
              </p>
              {!emptyRun && <p className="mt-1 text-sm leading-5">{described.heading}. {described.body}</p>}
              {emptyRun ? null : !active.simulation ? (
                <p className="mt-2 text-xs" data-testid="simulation-diagnostics">{visibleDiagnosticDetail(active.diagnostics, diagnosisHidden)}</p>
              ) : frontend ? (
                <FrontendCommit simulation={active.simulation} />
              ) : (
                <>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-xs" data-testid="evidence-metrics">
                    <p className="rounded-lg bg-muted/70 px-2 py-1.5">Throughput {active.simulation.throughput}/s</p>
                    <p className="rounded-lg bg-muted/70 px-2 py-1.5">p95 {formatP95(active.simulation.p95Ms)}</p>
                    <p className="rounded-lg bg-muted/70 px-2 py-1.5">Errors {(active.simulation.errorRate * 100).toFixed(1)}%</p>
                    <p className="rounded-lg bg-muted/70 px-2 py-1.5">Availability {(active.simulation.availability * 100).toFixed(1)}%</p>
                  </div>
                  <details className="mt-2 text-xs text-muted-foreground">
                    <summary className="cursor-pointer">More run metrics</summary>
                    <p className="mt-1">Cost ${active.simulation.estimatedCostUsd} · tokens {active.simulation.tokenConsumption} · recovery {displayMetric(active.simulation.recoverySec)}{active.simulation.recoverySec === Number.POSITIVE_INFINITY ? "" : "s"}</p>
                    {previous?.simulation && <p className="mt-1">Previous p95 {formatP95(previous.simulation.p95Ms)}, errors {(previous.simulation.errorRate * 100).toFixed(1)}%</p>}
                  </details>
                  <div className="mt-2" data-testid="evidence-chart">
                    <p className="text-xs font-medium">p95 latency</p>
                    <div className="flex h-56">
                      <p className="flex w-4 shrink-0 items-center justify-center text-[10px] text-muted-foreground [writing-mode:vertical-rl] rotate-180">
                        {chartSeconds ? "Latency (s)" : "Latency (ms)"}
                      </p>
                      <div className="min-w-0 flex-1">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData} margin={{ top: 16, right: 28, bottom: 20, left: 0 }}>
                          <XAxis
                            dataKey="t"
                            tick={{ fontSize: 10 }}
                            label={{ value: "Time (s)", position: "insideBottom", offset: -10, fontSize: 10 }}
                          />
                          <YAxis
                            tick={{ fontSize: 10 }}
                            width={40}
                            tickFormatter={(value: number) => chartSeconds ? value.toFixed(1) : String(Math.round(value))}
                          />
                          <ChartTooltip formatter={(value) => [`${chartSeconds ? Number(value).toFixed(1) : value} ${chartUnit}`, ""]} />
                          <Legend verticalAlign="top" height={22} wrapperStyle={{ fontSize: 11 }} />
                          {chartLimit !== undefined && (
                            <ReferenceLine y={chartLimit} stroke="var(--ink-3)" strokeDasharray="4 4" label={{ value: "Limit", position: "insideTopRight", fontSize: 10 }} />
                          )}
                          {previous && <Line type="monotone" dataKey="previous" name="Previous run" stroke="var(--ink-3)" dot={false} strokeWidth={1} />}
                          <Line type="monotone" dataKey="p95Ms" name="This run" stroke={active.passed ? "var(--foreground)" : "var(--load)"} dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                </>
              )}
              {active.simulation && active.simulation.workflowTrace.length > 0 && (
                <div className="mt-2 rounded border border-border p-2 text-xs" data-testid="workflow-trace">
                  <p className="font-medium">Workflow trace · final state {active.simulation.workflowFinalState}</p>
                  <p>Recovered {active.simulation.workflowRecovered} · blind retries {active.simulation.blindRetries} · duplicate publishes {active.simulation.duplicateSideEffects} · unauthorized executions {active.simulation.unauthorizedExecutions}</p>
                  {!diagnosisHidden && (
                    <ol className="mt-1 list-decimal space-y-1 pl-4">
                      {active.simulation.workflowTrace.map((event, index) => (
                        <li key={`${event.at}-${index}`}>{event.kind === "observation" ? event.detail : `${event.from} → ${event.to}: ${event.detail}`}</li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </div>
            {!emptyRun && <div className="min-w-0">
            <table className="w-full table-fixed text-left text-xs">
              <colgroup>
                <col className="w-[30%]" />
                <col className="w-[22%]" />
                <col className="w-[30%]" />
                <col className="w-[18%]" />
              </colgroup>
              <thead>
                <tr className="text-ink-3">
                  <th className="py-1 pr-3 font-medium">Check</th>
                  <th className="py-1 pr-3 font-medium">Current</th>
                  <th className="py-1 pr-3 font-medium">Limit</th>
                  <th className="py-1 pl-2 font-medium">Previous</th>
                </tr>
              </thead>
              <tbody>
                {active.checks.map((check) => {
                  const prior = previous?.checks.find((item) => item.label === check.label);
                  const note = scenario ? visibleCheckNote(active, check, scenario, testedArchitecture, diagnosisHidden) : null;
                  const limitClass = checkLimitStaysOnOneLine(check) ? "whitespace-nowrap" : "whitespace-normal";
                  return (
                    <tr
                      key={check.label}
                      className="border-t border-border align-top"
                      data-testid={check.passed ? undefined : "failed-check"}
                    >
                      <td className="py-1 pr-3 [overflow-wrap:normal] [word-break:normal]">
                        {check.label}
                        {note && <p className="mt-1 text-muted-foreground">{note}</p>}
                      </td>
                      <td className={`py-1 pr-3 font-mono [overflow-wrap:normal] [word-break:normal] ${check.passed ? "" : "text-fail"}`}>{formatCheckValue(check)}</td>
                      <td className={`py-1 pr-3 font-mono [overflow-wrap:normal] [word-break:normal] ${limitClass}`}>{formatCheckLimit(check)}</td>
                      <td className="py-1 pl-2 font-mono [overflow-wrap:normal] [word-break:normal]">{prior ? formatCheckValue(prior) : "none"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>}
          </div>
        )}
        {evidenceStale && !active && (
          <p className="mt-2 text-xs text-load">Some public results are out of date. Submit will ask whether to rerun them.</p>
        )}
        {scenario && store.mode !== "sandbox" && (
          <div className="mt-3">
            <button type="button" className="text-sm font-semibold" onClick={() => onJustificationOpen(!justificationOpen)}>
              Submit justification
            </button>
            {justificationOpen && (
              <div className="mt-2 grid gap-3 lg:grid-cols-2">
                <div className="space-y-2">
                  {JUSTIFICATION_FIELDS.map(([key, label]) => (
                    <label key={key} className="block text-xs">
                      {label}
                      <Textarea
                        data-testid={`justify-${key}`}
                        className="mt-1"
                        value={store.justification[key as keyof Justification]}
                        onChange={(event) => store.setJustificationField(key, event.target.value)}
                      />
                    </label>
                  ))}
                </div>
                <div>
                  <Button variant={submitReady ? "default" : "outline"} data-testid="submit-interview" onClick={onRequestSubmit}>Submit architecture</Button>
                </div>
              </div>
            )}
          </div>
        )}
        <p className="mt-2 text-[11px] text-ink-3">{active ? (active.simulation ? `Seed ${active.simulation.seed}. ${active.simulation.disclaimer}` : `Seed ${active.seed ?? "unknown"}. No simulation metrics were produced.`) : "Run a public test to see simulated estimates."}</p>
      </div>
    </div>
  );
}

function FrontendCommit({ simulation }: { simulation: NonNullable<TestOutcome["simulation"]> }) {
  const renderMs = simulation.p50Ms;
  const frames = Math.max(1, Math.ceil(renderMs / 16.7));
  return (
    <div className="mt-2 text-xs">
      <p>Render time {displayMetric(renderMs)} ms against 16.7 ms frames.</p>
      <div className="mt-2 flex h-8 items-end gap-px" aria-hidden>
        {Array.from({ length: Math.min(frames, 12) }, (_, index) => (
          <span key={index} className={`h-full flex-1 ${index === 0 ? "bg-load" : "bg-border"}`} />
        ))}
      </div>
      <p className="mt-2 font-mono">Main thread {Math.round(simulation.mainThreadUtilization * 100)}%. Dropped frames {simulation.droppedFrames}.</p>
    </div>
  );
}
