import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Justification } from "../grading/grade";
import type { TestOutcome } from "../grading/evaluate";
import type { Scenario } from "../scenarios/types";
import { useLabStore } from "../store/lab-store";
import { describeOutcome, displayMetric, type EvidenceFreshness } from "./workspace-evidence";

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
  freshness,
  justificationOpen,
  onJustificationOpen,
}: {
  scenario: Scenario | null;
  active: TestOutcome | undefined;
  previous: TestOutcome | undefined;
  freshness: EvidenceFreshness;
  justificationOpen: boolean;
  onJustificationOpen: (open: boolean) => void;
}) {
  const store = useLabStore();
  const publicTests = scenario?.publicTests ?? [];
  const described = active && scenario ? describeOutcome(active, scenario) : null;
  const test = scenario?.publicTests.find((item) => item.id === active?.testId)
    ?? (store.report ? scenario?.hiddenTests.find((item) => item.id === active?.testId) : undefined);
  const p95Limit = test?.checks.find((check) => check.metric === "p95Ms")?.value;
  const chart = (active?.simulation.timeline ?? []).map((point) => ({
    t: point.t,
    p95Ms: Math.max(point.p95Ms, 0.1),
    previous: previous?.simulation.timeline.find((item) => item.t === point.t)?.p95Ms,
  }));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 overflow-x-auto border-b border-border px-3 py-2">
        {publicTests.map((item) => {
          const result = store.results.find((entry) => entry.testId === item.id);
          const state = result ? (result.passed ? "Passed" : "Failed") : "Not run";
          return (
            <div key={item.id} className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-testid={`test-tab-${item.id}`}
                className={`rounded-md px-2 py-1 text-xs ${store.activeResultId === item.id ? "bg-muted font-medium" : "text-muted-foreground"}`}
                onClick={() => store.selectResult(item.id)}
              >
                {item.name} {state}
              </button>
              <Button size="sm" variant="outline" data-testid={`run-${item.id}`} onClick={() => store.runTest(item.id)}>
                Run
              </Button>
            </div>
          );
        })}
        {store.report && scenario?.hiddenTests.map((item) => (
          <Button key={item.id} size="sm" variant="outline" data-testid={`run-${item.id}`} onClick={() => store.runTest(item.id)}>
            {item.name}
          </Button>
        ))}
        <Button size="sm" className="ml-auto shrink-0" data-testid="run-all-public" onClick={() => store.runAllPublicTests()}>
          Run all tests
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
        <p className="text-[11px] text-muted-foreground">Simulated workload. These numbers are teaching estimates.</p>
        {freshness !== "current" && active && (
          <div className="mt-2">
            <p className="text-[15px] font-medium">These results are from rev {active.simulation.architectureRevision}</p>
            <p className="text-xs text-load">{freshness === "unverified" ? "Unverified" : "Out of date"}</p>
            <p className="text-xs text-muted-foreground">The design has changed since this run, or the session no longer has the snapshot this result used. Run the tests again to see what your change did.</p>
          </div>
        )}
        {active && described && !justificationOpen && (
          <div className="mt-2 grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
            <div>
              <p className="flex min-w-0 items-baseline gap-2">
                <span className={`text-[15px] font-medium ${active.passed ? "text-foreground" : "text-fail"}`} data-testid="test-outcome">
                  {active.passed ? "Passed" : "Failed"}: {active.name}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">rev {active.simulation.architectureRevision}</span>
              </p>
              <p className="mt-1 text-sm leading-5">{described.heading}. {described.body}</p>
              {scenario?.track === "frontend" ? (
                <FrontendCommit outcome={active} />
              ) : (
                <div className="mt-2 h-28">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chart}>
                      <XAxis dataKey="t" hide />
                      <YAxis hide scale="log" domain={["auto", "auto"]} />
                      <ChartTooltip />
                      {typeof p95Limit === "number" && <ReferenceLine y={p95Limit} stroke="var(--ink-3)" strokeDasharray="4 4" />}
                      {previous && <Line type="monotone" dataKey="previous" stroke="var(--ink-3)" dot={false} strokeWidth={1} />}
                      <Line type="monotone" dataKey="p95Ms" stroke={active.passed ? "var(--foreground)" : "var(--load)"} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
              {active.simulation.workflowTrace.length > 0 && (
                <div className="mt-2 rounded border border-border p-2 text-xs" data-testid="workflow-trace">
                  <p className="font-medium">Workflow trace · final state {active.simulation.workflowFinalState}</p>
                  <p>Recovered {active.simulation.workflowRecovered} · blind retries {active.simulation.blindRetries} · duplicate publishes {active.simulation.duplicateSideEffects} · unauthorized executions {active.simulation.unauthorizedExecutions}</p>
                  <ol className="mt-1 list-decimal space-y-1 pl-4">
                    {active.simulation.workflowTrace.map((event, index) => (
                      <li key={`${event.at}-${index}`}>{event.kind === "observation" ? event.detail : `${event.from} → ${event.to}: ${event.detail}`}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
            <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] text-left text-xs">
              <thead>
                <tr className="text-ink-3">
                  <th className="py-1 pr-2 font-medium">Check</th>
                  <th className="py-1 pr-2 font-medium">Limit</th>
                  <th className="py-1 pr-2 font-medium">Previous</th>
                  <th className="py-1 font-medium">Current</th>
                </tr>
              </thead>
              <tbody>
                {active.checks.map((check) => {
                  const prior = previous?.checks.find((item) => item.label === check.label);
                  return (
                    <tr key={check.label} className="border-t border-border">
                      <td className="py-1 pr-2">{check.label}</td>
                      <td className="py-1 pr-2 font-mono break-all">{check.expected}</td>
                      <td className="py-1 pr-2 font-mono break-all">{prior?.actual ?? "none"}</td>
                      <td className={`py-1 font-mono break-all ${check.passed ? "" : "text-fail"}`}>{check.actual.includes("Infinity") ? "Never" : check.actual}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
            {active.checks.filter((check) => !check.passed).map((check) => (
              <div key={check.label} className="rounded-lg bg-fail/10 p-2.5 text-xs leading-5 xl:col-span-2" data-testid="failed-check">
                <p>{check.label}</p>
                <p>Expected {check.expected}. Actual {check.actual.includes("Infinity") ? check.actual.replace("Infinity", "Never") : check.actual}.</p>
                <p>Origin: {check.originLabel ?? "path"}. {check.consequence}</p>
              </div>
            ))}
          </div>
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
                  <Button data-testid="submit-interview" onClick={() => void store.submit()}>Submit architecture</Button>
                </div>
              </div>
            )}
          </div>
        )}
        <p className="mt-2 text-[11px] text-ink-3">{active ? `Seed ${active.simulation.seed}. ${active.simulation.disclaimer}` : "Run a public test to see simulated estimates."}</p>
      </div>
    </div>
  );
}

function FrontendCommit({ outcome }: { outcome: TestOutcome }) {
  const renderMs = outcome.simulation.p50Ms;
  const frames = Math.max(1, Math.ceil(renderMs / 16.7));
  return (
    <div className="mt-2 text-xs">
      <p>Render time {displayMetric(renderMs)} ms against 16.7 ms frames.</p>
      <div className="mt-2 flex h-8 items-end gap-px" aria-hidden>
        {Array.from({ length: Math.min(frames, 12) }, (_, index) => (
          <span key={index} className={`h-full flex-1 ${index === 0 ? "bg-load" : "bg-border"}`} />
        ))}
      </div>
      <p className="mt-2 font-mono">Main thread {outcome.simulation.mainThreadUtilization}. Dropped frames {outcome.simulation.droppedFrames}.</p>
    </div>
  );
}
