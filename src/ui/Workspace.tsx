import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { modelCompanionAvailable } from "../ai/companion-client";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CATALOG, catalogEntry } from "../domain/catalog";
import type { ComponentConfig } from "../domain/types";
import { getScenario } from "../scenarios/catalog";
import { useLabStore } from "../store/lab-store";
import { CanvasPanel } from "./CanvasPanel";
import { clampLayout, DEFAULT_LAYOUT, loadLayout, saveLayout, type PaneLayout } from "./pane-layout";
import { ResizeHandle } from "./ResizeHandle";
import { SectionFrame } from "./SectionFrame";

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

type MobilePane = "catalog" | "requirements" | "canvas" | "inspector" | "assistant" | "simulation";

export function Workspace() {
  const store = useLabStore();
  const scenario = store.scenarioId ? getScenario(store.scenarioId) : null;
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [modelConfigured, setModelConfigured] = useState(false);
  const [mobilePane, setMobilePane] = useState<MobilePane>("canvas");
  const [layout, setLayout] = useState<PaneLayout>(() => (typeof window === "undefined" ? DEFAULT_LAYOUT : loadLayout()));
  const conversationEnd = useRef<HTMLDivElement>(null);
  const layoutRef = useRef(layout);
  const dragOrigin = useRef(layout);
  const bottomRow = useRef<HTMLDivElement>(null);
  layoutRef.current = layout;
  const selected = store.architecture.nodes.find((node) => node.id === store.selectedNodeId) ?? null;
  const selectedEdge = store.architecture.edges.find((edge) => edge.id === store.selectedEdgeId) ?? null;
  const active = store.results.find((result) => result.testId === store.activeResultId) ?? store.results.at(-1);
  const previous = store.previousResults.find((result) => result.testId === active?.testId);

  const catalog = useMemo(() => {
    const lower = query.toLowerCase();
    return CATALOG.filter((entry) => entry.label.toLowerCase().includes(lower) || entry.type.includes(lower));
  }, [query]);

  const sample = active?.simulation.nodes.find((node) => node.nodeId === selected?.id);
  const collapsed = store.collapsed;

  useEffect(() => {
    saveLayout(layout);
  }, [layout]);

  useEffect(() => {
    void modelCompanionAvailable().then(setModelConfigured);
  }, []);

  useEffect(() => {
    conversationEnd.current?.scrollIntoView({ block: "end" });
  }, [store.conversation.length]);

  const updateLayout = (patch: Partial<PaneLayout>) => {
    setLayout((current) => clampLayout({ ...current, ...patch }, { width: window.innerWidth, height: window.innerHeight }));
  };

  const beginDrag = () => {
    dragOrigin.current = layoutRef.current;
  };

  return (
    <div className="flex h-[calc(100vh-49px)] min-h-0 flex-col bg-background text-foreground">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-sm">
        <Button size="sm" variant="ghost" onClick={() => store.setView("dashboard")}>Dashboard</Button>
        <strong>{scenario?.title ?? "Sandbox"}</strong>
        <span className="text-muted-foreground" data-testid="session-mode">{store.interviewLocked ? "interview locked" : store.reviewUnlocked ? "review" : store.mode}</span>
        {store.interviewLocked && (
          <Button size="sm" variant="outline" data-testid="abandon-to-tutor" onClick={() => void store.abandonToTutor()}>
            Abandon and open tutor
          </Button>
        )}
        <span className="text-muted-foreground">rev {store.architecture.revision}</span>
        <Button size="sm" variant="outline" onClick={() => store.undo()}>Undo</Button>
        <Button size="sm" variant="outline" onClick={() => store.redo()}>Redo</Button>
        {(["catalog", "requirements", "inspector", "assistant", "simulation"] as const).map((panel) => (
          <Button key={panel} size="sm" variant="outline" className="hidden lg:inline-flex" onClick={() => store.togglePanel(panel)}>
            {collapsed[panel] ? `Show ${panel}` : panel}
          </Button>
        ))}
      </div>
      <div className="flex gap-1 overflow-auto border-b border-border px-2 py-1 lg:hidden">
        {(["catalog", "requirements", "canvas", "inspector", "assistant", "simulation"] as const).map((pane) => (
          <Button key={pane} size="sm" variant={mobilePane === pane ? "default" : "outline"} onClick={() => setMobilePane(pane)}>
            {pane}
          </Button>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <div
          className={`min-h-0 flex-col lg:w-[var(--left-pane)] ${mobilePane === "catalog" || mobilePane === "requirements" ? "flex" : "hidden lg:flex"}`}
          style={{ ["--left-pane"]: `${layout.left}px` } as CSSProperties}
        >
          <div className="flex min-h-0 flex-1 flex-col">
            <SectionFrame
              title="Add component"
              testId="catalog-panel"
              collapsed={Boolean(collapsed.catalog)}
              mobileVisible={mobilePane === "catalog"}
              onToggle={() => store.togglePanel("catalog")}
              className={collapsed.requirements ? "min-h-0 flex-1" : ""}
              flush
            >
              <div className="flex h-full min-h-0 flex-col p-3" style={{ height: collapsed.requirements ? "100%" : layout.catalog }}>
                <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter catalog" data-testid="catalog-filter" />
                <div className="mt-2 min-h-0 flex-1 space-y-1 overflow-auto">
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
              </div>
            </SectionFrame>
            {!collapsed.catalog && !collapsed.requirements && (
              <div onPointerDown={beginDrag}>
                <ResizeHandle
                  orientation="horizontal"
                  label="Resize catalog and requirements"
                  testId="resize-catalog"
                  onDrag={(delta) => updateLayout({ catalog: dragOrigin.current.catalog + delta })}
                  onReset={() => updateLayout({ catalog: DEFAULT_LAYOUT.catalog })}
                />
              </div>
            )}
            <SectionFrame
              title="Requirements"
              testId="requirements-panel"
              collapsed={Boolean(collapsed.requirements)}
              mobileVisible={mobilePane === "requirements"}
              onToggle={() => store.togglePanel("requirements")}
              className="min-h-0 flex-1"
            >
              {scenario ? (
                <>
                  <p className="text-sm text-muted-foreground">{scenario.summary}</p>
                  <ul className="mt-3 list-disc space-y-1 pl-4 text-sm">
                    {scenario.customerObjectives.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                  <ul className="mt-3 space-y-2 text-sm">
                    {scenario.requirements.map((requirement) => (
                      <li key={requirement.id}><span className="text-muted-foreground">{requirement.kind}: </span>{requirement.text}</li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs text-muted-foreground">{scenario.budget}</p>
                  {(store.mode === "guided" || store.mode === "tutor" || store.reviewUnlocked) && (
                    <div className="mt-3">
                      <Button size="sm" variant="outline" onClick={() => store.revealHint()}>Hint</Button>
                      {scenario.hints.slice(0, store.hintLevel).map((hint) => <p key={hint} className="mt-2 text-sm">{hint}</p>)}
                    </div>
                  )}
                  {store.interviewLocked && <p className="mt-3 text-xs text-amber-500">Formal interview is locked. The companion can clarify requirements and report evidence. It will not suggest the design.</p>}
                  {store.mode === "tutor" && !store.reviewUnlocked && <p className="mt-3 text-xs text-muted-foreground">Tutor mode can discuss this placement, starting with a question and giving a recommendation when you ask or stay stuck.</p>}
                  {store.reviewUnlocked && <p className="mt-3 text-xs text-muted-foreground">Review is unlocked. Hidden results, alternatives, and tutor explanations are available.</p>}
                  {store.mode === "drill" && <p className="mt-3 text-xs text-amber-500">This starting architecture has hidden weaknesses. Use test evidence to find them.</p>}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Sandbox has no required design. Build any graph and run a manual simulation from a scenario later if you want thresholds.</p>
              )}
            </SectionFrame>
          </div>
        </div>
        {!collapsed.catalog || !collapsed.requirements ? (
          <div className="flex self-stretch" onPointerDown={beginDrag}>
            <ResizeHandle
              orientation="vertical"
              label="Resize the left panels"
              testId="resize-left"
              onDrag={(delta) => updateLayout({ left: dragOrigin.current.left + delta })}
              onReset={() => updateLayout({ left: DEFAULT_LAYOUT.left })}
            />
          </div>
        ) : null}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <SectionFrame
            title="Canvas"
            testId="canvas-section"
            collapsed={Boolean(collapsed.canvas)}
            mobileVisible={mobilePane === "canvas"}
            onToggle={() => store.togglePanel("canvas")}
            className="min-h-0 flex-1"
            flush
          >
            <CanvasPanel />
          </SectionFrame>
          <div onPointerDown={beginDrag}>
            <ResizeHandle
              orientation="horizontal"
              label="Resize the lower panels"
              testId="resize-bottom"
              onDrag={(delta) => updateLayout({ bottom: dragOrigin.current.bottom - delta })}
              onReset={() => updateLayout({ bottom: DEFAULT_LAYOUT.bottom })}
            />
          </div>
          <div
            ref={bottomRow}
            className={`min-h-0 ${mobilePane === "assistant" || mobilePane === "simulation" ? "flex" : "hidden lg:flex"}`}
            style={{ height: layout.bottom }}
          >
            <SectionFrame
              title="Assistant"
              testId="assistant-panel"
              collapsed={Boolean(collapsed.assistant)}
              mobileVisible={mobilePane === "assistant"}
              onToggle={() => store.togglePanel("assistant")}
              className="min-h-0"
              flush
              style={{ width: collapsed.simulation || collapsed.assistant ? undefined : `${layout.assistant * 100}%` }}
            >
              <div
                className="flex h-full min-h-0 flex-col p-3"
                style={{ width: collapsed.simulation ? "100%" : undefined }}
              >
                <p className="text-xs text-muted-foreground">
                  {store.interviewLocked
                    ? "Interviewer. Clarifies the prompt, asks questions, and runs only the changes and simulations you request."
                    : "Tutor. It can inspect this architecture and explain the current placement."}
                  {" "}Offline commands stay available. The model cannot change the architecture or the simulation results.
                </p>
                <label className="mt-2 flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    data-testid="model-opt-in"
                    checked={store.modelOptIn}
                    disabled={!modelConfigured}
                    onChange={(event) => store.setModelOptIn(event.target.checked)}
                  />
                  {modelConfigured ? "Use the configured model for companion replies" : "Model companion is not configured. Offline replies stay in use."}
                </label>
                <div className="mt-2 min-h-0 flex-1 space-y-2 overflow-auto text-sm">
                  {store.conversation.map((turn, index) => (
                    <p key={`${turn.role}-${index}`}><span className="text-muted-foreground">{turn.role}: </span>{turn.text}</p>
                  ))}
                  <div ref={conversationEnd} />
                </div>
                <form
                  className="mt-2 flex gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!message.trim()) return;
                    void store.askAssistant(message);
                    setMessage("");
                  }}
                >
                  <Input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Add a queue between the API and workers" data-testid="assistant-input" />
                  <Button type="submit">Send</Button>
                </form>
              </div>
            </SectionFrame>
            {!collapsed.assistant && !collapsed.simulation && (
              <div className="flex self-stretch" onPointerDown={beginDrag}>
                <ResizeHandle
                  orientation="vertical"
                  label="Resize assistant and simulation"
                  testId="resize-assistant"
                  onDrag={(delta) => {
                    const width = bottomRow.current?.clientWidth ?? 1;
                    updateLayout({ assistant: dragOrigin.current.assistant + delta / width });
                  }}
                  onReset={() => updateLayout({ assistant: DEFAULT_LAYOUT.assistant })}
                />
              </div>
            )}
            <SectionFrame
              title="Simulation"
              testId="simulation-panel"
              collapsed={Boolean(collapsed.simulation)}
              mobileVisible={mobilePane === "simulation"}
              onToggle={() => store.togglePanel("simulation")}
              className="min-h-0 min-w-0 flex-1"
            >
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
            </SectionFrame>
          </div>
        </div>
        {!collapsed.inspector && (
          <div className="flex self-stretch" onPointerDown={beginDrag}>
            <ResizeHandle
              orientation="vertical"
              label="Resize the inspector"
              testId="resize-inspector"
              onDrag={(delta) => updateLayout({ right: dragOrigin.current.right - delta })}
              onReset={() => updateLayout({ right: DEFAULT_LAYOUT.right })}
            />
          </div>
        )}
        <div
          className={`min-h-0 ${collapsed.inspector ? "lg:w-8" : "lg:w-[var(--right-pane)]"}`}
          style={{ ["--right-pane"]: `${layout.right}px` } as CSSProperties}
        >
          <SectionFrame
            title="Inspector"
            testId="inspector-panel"
            collapsed={Boolean(collapsed.inspector)}
            mobileVisible={mobilePane === "inspector"}
            onToggle={() => store.togglePanel("inspector")}
            className="h-full"
          >
            {selected ? (
              <div className="space-y-2">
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
              <div className="space-y-2 text-sm">
                <p>Connection {selectedEdge.source} → {selectedEdge.target}</p>
                <Input value={selectedEdge.label} onChange={(event) => store.dispatch({ type: "label_edge", edgeId: selectedEdge.id, label: event.target.value })} />
                <Button size="sm" variant="outline" onClick={() => store.dispatch({ type: "label_edge", edgeId: selectedEdge.id, label: selectedEdge.label, kind: selectedEdge.kind === "sync" ? "async" : "sync" })}>
                  Mark {selectedEdge.kind === "sync" ? "async" : "sync"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => store.dispatch({ type: "label_edge", edgeId: selectedEdge.id, label: selectedEdge.label, boundary: "trust" })}>Trust boundary</Button>
                <Button size="sm" variant="destructive" onClick={() => store.dispatch({ type: "disconnect_components", edgeId: selectedEdge.id })}>Disconnect</Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Select a component or connection.</p>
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
          </SectionFrame>
        </div>
      </div>
    </div>
  );
}
