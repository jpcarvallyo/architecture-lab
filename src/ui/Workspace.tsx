import { useMemo, useState } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CATALOG, catalogEntry } from "../domain/catalog";
import type { ComponentConfig } from "../domain/types";
import { getScenario } from "../scenarios/catalog";
import { useLabStore } from "../store/lab-store";
import { CanvasPanel } from "./CanvasPanel";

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

export function Workspace() {
  const store = useLabStore();
  const scenario = store.scenarioId ? getScenario(store.scenarioId) : null;
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [mobilePane, setMobilePane] = useState<"requirements" | "canvas" | "inspector" | "assistant" | "simulation">("canvas");
  const selected = store.architecture.nodes.find((node) => node.id === store.selectedNodeId) ?? null;
  const selectedEdge = store.architecture.edges.find((edge) => edge.id === store.selectedEdgeId) ?? null;
  const active = store.results.find((result) => result.testId === store.activeResultId) ?? store.results.at(-1);
  const previous = store.previousResults.find((result) => result.testId === active?.testId);

  const catalog = useMemo(() => {
    const lower = query.toLowerCase();
    return CATALOG.filter((entry) => entry.label.toLowerCase().includes(lower) || entry.type.includes(lower));
  }, [query]);

  const sample = active?.simulation.nodes.find((node) => node.nodeId === selected?.id);

  return (
    <div className="flex h-[calc(100vh-49px)] min-h-0 flex-col bg-background text-foreground">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-sm">
        <Button size="sm" variant="ghost" onClick={() => store.setView("dashboard")}>Dashboard</Button>
        <strong>{scenario?.title ?? "Sandbox"}</strong>
        <span className="text-muted-foreground">{store.mode}</span>
        <span className="text-muted-foreground">rev {store.architecture.revision}</span>
        <Button size="sm" variant="outline" onClick={() => store.undo()}>Undo</Button>
        <Button size="sm" variant="outline" onClick={() => store.redo()}>Redo</Button>
        <Button size="sm" variant="outline" className="hidden lg:inline-flex" onClick={() => store.togglePanel("requirements")}>Requirements</Button>
        <Button size="sm" variant="outline" className="hidden lg:inline-flex" onClick={() => store.togglePanel("inspector")}>Inspector</Button>
        <Button size="sm" variant="outline" className="hidden lg:inline-flex" onClick={() => store.togglePanel("assistant")}>Assistant</Button>
        <Button size="sm" variant="outline" className="hidden lg:inline-flex" onClick={() => store.togglePanel("simulation")}>Simulation</Button>
      </div>
      <div className="flex gap-1 overflow-auto border-b border-border px-2 py-1 lg:hidden">
        {(["requirements", "canvas", "inspector", "assistant", "simulation"] as const).map((pane) => (
          <Button key={pane} size="sm" variant={mobilePane === pane ? "default" : "outline"} onClick={() => setMobilePane(pane)}>
            {pane}
          </Button>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[260px_minmax(0,1fr)_280px]">
        {!store.collapsed.requirements && (
          <aside className={`relative z-10 min-h-0 overflow-auto border-r border-border bg-background p-3 ${mobilePane === "requirements" ? "block" : "hidden lg:block"}`} data-testid="requirements-panel">
            <h3 className="text-sm font-semibold">Add component</h3>
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter catalog" className="mt-2" data-testid="catalog-filter" />
            <div className="mt-2 max-h-72 space-y-1 overflow-auto lg:max-h-48">
              {catalog.map((entry) => (
                <button
                  key={entry.type}
                  type="button"
                  data-testid={`add-${entry.type}`}
                  className="block w-full rounded border border-border px-2 py-1 text-left text-xs hover:bg-muted"
                  onClick={() => store.dispatch({ type: "add_component", componentType: entry.type })}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <h2 className="mt-4 text-sm font-semibold">Requirements</h2>
            {scenario ? (
              <>
                <p className="mt-2 text-sm text-muted-foreground">{scenario.summary}</p>
                <ul className="mt-3 list-disc space-y-1 pl-4 text-sm">
                  {scenario.customerObjectives.map((item) => <li key={item}>{item}</li>)}
                </ul>
                <ul className="mt-3 space-y-2 text-sm">
                  {scenario.requirements.map((requirement) => (
                    <li key={requirement.id}><span className="text-muted-foreground">{requirement.kind}: </span>{requirement.text}</li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-muted-foreground">{scenario.budget}</p>
                {store.mode === "guided" && (
                  <div className="mt-3">
                    <Button size="sm" variant="outline" onClick={() => store.revealHint()}>Hint</Button>
                    {scenario.hints.slice(0, store.hintLevel).map((hint) => <p key={hint} className="mt-2 text-sm">{hint}</p>)}
                  </div>
                )}
                {store.mode === "interview" && <p className="mt-3 text-xs text-amber-500">Interview mode shows requirements and evidence. It does not suggest the design.</p>}
                {store.mode === "drill" && <p className="mt-3 text-xs text-amber-500">This starting architecture has hidden weaknesses. Use test evidence to find them.</p>}
              </>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">Sandbox has no required design. Build any graph and run a manual simulation from a scenario later if you want thresholds.</p>
            )}
          </aside>
        )}
        <section className={`min-h-[320px] min-w-0 ${mobilePane === "canvas" ? "block" : "hidden lg:block"}`}>
          <CanvasPanel />
        </section>
        {!store.collapsed.inspector && (
          <aside className={`min-h-0 overflow-auto border-l border-border p-3 ${mobilePane === "inspector" ? "block" : "hidden lg:block"}`} data-testid="inspector-panel">
            <h2 className="text-sm font-semibold">Properties and diagnostics</h2>
            {selected ? (
              <div className="mt-2 space-y-2">
                <p className="text-sm font-medium">{selected.label}</p>
                <p className="text-xs text-muted-foreground">{catalogEntry(selected.type).summary}</p>
                {catalogEntry(selected.type).fields.map((field) => (
                  <label key={field} className="block text-xs">
                    {field}
                    <Input
                      data-testid={`prop-${selected.id}-${field}`}
                      className="mt-1"
                      value={String(selected.config[field])}
                      onChange={(event) => {
                        const current = selected.config[field];
                        const raw = event.target.value;
                        const value = typeof current === "number" ? Number(raw) : typeof current === "boolean" ? raw === "true" : raw;
                        store.dispatch({
                          type: "update_component",
                          nodeId: selected.id,
                          config: { [field]: value } as Partial<ComponentConfig>,
                        });
                      }}
                    />
                  </label>
                ))}
                <label className="block text-xs">Trust zone
                  <Input className="mt-1" value={selected.trustZone} onChange={(event) => store.dispatch({ type: "update_component", nodeId: selected.id, trustZone: event.target.value })} />
                </label>
                <label className="block text-xs">Tenant scope
                  <Input className="mt-1" value={selected.tenantScope} onChange={(event) => store.dispatch({ type: "update_component", nodeId: selected.id, tenantScope: event.target.value })} />
                </label>
                <label className="block text-xs">Data owner
                  <Input className="mt-1" value={selected.dataOwner} onChange={(event) => store.dispatch({ type: "update_component", nodeId: selected.id, dataOwner: event.target.value })} />
                </label>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => store.dispatch({ type: "clone_component", nodeId: selected.id })}>Clone</Button>
                  <Button size="sm" variant="destructive" data-testid="remove-component" onClick={() => store.dispatch({ type: "remove_component", nodeId: selected.id })}>Remove</Button>
                </div>
                {sample && (
                  <div className="rounded border border-border p-2 text-xs">
                    <p className="font-medium">{sample.health}</p>
                    <p>{sample.detail}</p>
                  </div>
                )}
              </div>
            ) : selectedEdge ? (
              <div className="mt-2 space-y-2 text-sm">
                <p>Connection {selectedEdge.source} → {selectedEdge.target}</p>
                <Input value={selectedEdge.label} onChange={(event) => store.dispatch({ type: "label_edge", edgeId: selectedEdge.id, label: event.target.value })} />
                <Button size="sm" variant="outline" onClick={() => store.dispatch({ type: "label_edge", edgeId: selectedEdge.id, label: selectedEdge.label, kind: selectedEdge.kind === "sync" ? "async" : "sync" })}>
                  Mark {selectedEdge.kind === "sync" ? "async" : "sync"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => store.dispatch({ type: "label_edge", edgeId: selectedEdge.id, label: selectedEdge.label, boundary: "trust" })}>Trust boundary</Button>
                <Button size="sm" variant="destructive" onClick={() => store.dispatch({ type: "disconnect_components", edgeId: selectedEdge.id })}>Disconnect</Button>
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">Select a component or connection.</p>
            )}
            <Button
              className="mt-3"
              size="sm"
              variant="outline"
              onClick={() => {
                const ids = store.architecture.nodes.slice(0, 2).map((node) => node.id);
                if (ids.length === 2) store.dispatch({ type: "group_components", nodeIds: ids, label: "Group" });
              }}
            >
              Group first two
            </Button>
          </aside>
        )}
      </div>
      <div className="relative z-20 grid h-[32vh] grid-cols-1 overflow-auto border-t border-border bg-background lg:grid-cols-2">
        {!store.collapsed.assistant && (
          <section className={`min-h-0 flex-col border-r border-border p-3 ${mobilePane === "assistant" ? "flex" : "hidden lg:flex"}`} data-testid="assistant-panel">
            <h2 className="text-sm font-semibold">Implementation assistant</h2>
            <p className="text-xs text-muted-foreground">Offline mode. No API key required. The assistant can only issue validated architecture commands.</p>
            <div className="mt-2 min-h-0 flex-1 space-y-2 overflow-auto text-sm">
              {store.conversation.map((turn, index) => (
                <p key={`${turn.role}-${index}`}><span className="text-muted-foreground">{turn.role}: </span>{turn.text}</p>
              ))}
            </div>
            <form
              className="mt-2 flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (!message.trim()) return;
                store.askAssistant(message);
                setMessage("");
              }}
            >
              <Input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Add a queue between the API and workers" data-testid="assistant-input" />
              <Button type="submit">Send</Button>
            </form>
          </section>
        )}
        {!store.collapsed.simulation && (
          <section className={`min-h-0 overflow-auto p-3 ${mobilePane === "simulation" ? "block" : "hidden lg:block"}`} data-testid="simulation-panel">
            <h2 className="text-sm font-semibold">Simulation</h2>
            <p className="text-xs text-amber-500">Simulated traffic, failures, cost, and time. Not a real deployment.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {(scenario?.publicTests ?? []).map((test) => (
                <Button key={test.id} size="sm" variant="outline" data-testid={`run-${test.id}`} onClick={() => store.runTest(test.id)}>
                  {test.name}
                </Button>
              ))}
              {store.report && scenario?.hiddenTests.map((test) => (
                <Button key={test.id} size="sm" variant="outline" onClick={() => store.runTest(test.id)}>{test.name}</Button>
              ))}
            </div>
            {active && (
              <div className="mt-3 space-y-2 text-sm">
                <p data-testid="test-outcome">{active.passed ? "Passed" : "Failed"}: {active.name}</p>
                <p>Throughput {active.simulation.throughput}/s · p95 {active.simulation.p95Ms} ms · errors {(active.simulation.errorRate * 100).toFixed(1)}% · availability {(active.simulation.availability * 100).toFixed(1)}%</p>
                <p>Cost estimate ${active.simulation.estimatedCostUsd} · tokens {active.simulation.tokenConsumption} · recovery {active.simulation.recoverySec}s</p>
                {previous && <p className="text-xs text-muted-foreground">Previous p95 {previous.simulation.p95Ms} ms, errors {(previous.simulation.errorRate * 100).toFixed(1)}%</p>}
                {active.simulation.workflowTrace.length > 0 && (
                  <div className="rounded border border-border p-2 text-xs" data-testid="workflow-trace">
                    <p className="font-medium">Workflow trace · final state {active.simulation.workflowFinalState}</p>
                    <p>Recovered {active.simulation.workflowRecovered} · blind retries {active.simulation.blindRetries} · duplicate publishes {active.simulation.duplicateSideEffects} · unauthorized executions {active.simulation.unauthorizedExecutions}</p>
                    <ol className="mt-1 list-decimal space-y-1 pl-4">
                      {active.simulation.workflowTrace.map((event, index) => (
                        <li key={`${event.at}-${index}`}>{event.kind === "observation" ? event.detail : `${event.from} → ${event.to}: ${event.detail}`}</li>
                      ))}
                    </ol>
                  </div>
                )}
                {active.checks.filter((check) => !check.passed).map((check) => (
                  <div key={check.label} className="rounded border border-red-500/40 p-2 text-xs" data-testid="failed-check">
                    <p>{check.label}</p>
                    <p>Expected {check.expected}. Actual {check.actual}.</p>
                    <p>Origin: {check.originLabel ?? "path"}. {check.consequence}</p>
                  </div>
                ))}
                <div className="h-32">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={active.simulation.timeline}>
                      <XAxis dataKey="t" hide />
                      <YAxis hide />
                      <Tooltip />
                      <Line type="monotone" dataKey="queueDepth" stroke="#38bdf8" dot={false} />
                      <Line type="monotone" dataKey="p95Ms" stroke="#f59e0b" dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
            {scenario && store.mode !== "sandbox" && (
              <details className="mt-4 space-y-2">
                <summary className="cursor-pointer text-sm font-semibold">Submit justification</summary>
                {JUSTIFICATION_FIELDS.map(([key, label]) => (
                  <label key={key} className="block text-xs">
                    {label}
                    <Textarea
                      data-testid={`justify-${key}`}
                      className="mt-1"
                      value={store.justification[key]}
                      onChange={(event) => store.setJustificationField(key, event.target.value)}
                    />
                  </label>
                ))}
                <Button data-testid="submit-interview" onClick={() => void store.submit()}>Submit architecture</Button>
              </details>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
