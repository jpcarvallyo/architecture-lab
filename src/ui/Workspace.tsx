import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Moon, MoreHorizontal, Redo2, Sun, Undo2 } from "lucide-react";
import { modelCompanionAvailable } from "../ai/companion-client";
import { Line, LineChart, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { catalogEntry } from "../domain/catalog";
import type { ComponentConfig } from "../domain/types";
import { suggestedPrompts } from "../domain/activity";
import { getScenario } from "../scenarios/catalog";
import { useLabStore } from "../store/lab-store";
import { CanvasPanel } from "./CanvasPanel";
import { LogoMark } from "./Logo";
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

type MobilePane = "requirements" | "canvas" | "inspector" | "assistant" | "simulation";

function sessionModeText(interviewLocked: boolean, reviewUnlocked: boolean, mode: string) {
  if (interviewLocked) return "interview locked";
  if (reviewUnlocked) return "review";
  return mode;
}

function modeTail(modeText: string, modelReplies: boolean) {
  const availability = modelReplies ? "model replies" : "offline";
  return modeText.includes(" ") ? `, ${availability}` : ` mode, ${availability}`;
}

function SessionMode({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span data-testid="session-mode" className={`capitalize ${className}`}>
      {text}
    </span>
  );
}

function useDesktopLayout() {
  const [desktop, setDesktop] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return desktop;
}

export function Workspace() {
  const store = useLabStore();
  const scenario = store.scenarioId ? getScenario(store.scenarioId) : null;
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
  const prompts = suggestedPrompts({
    mode: store.mode,
    interviewLocked: store.interviewLocked && !store.reviewUnlocked,
    scenario: scenario ?? null,
    selectedLabel: selected?.label ?? null,
  });
  const selectedEdge = store.architecture.edges.find((edge) => edge.id === store.selectedEdgeId) ?? null;
  const active = store.results.find((result) => result.testId === store.activeResultId) ?? store.results.at(-1);
  const previous = store.previousResults.find((result) => result.testId === active?.testId);

  const sample = active?.simulation.nodes.find((node) => node.nodeId === selected?.id);
  const collapsed = store.collapsed;
  const desktop = useDesktopLayout();
  const modeText = sessionModeText(store.interviewLocked, store.reviewUnlocked, store.mode);
  const modelReplies = store.modelOptIn && modelConfigured;
  const companionTail = modeTail(modeText, modelReplies);
  const modeInCompanion = desktop && !collapsed.assistant;
  const modeOnRail = desktop && Boolean(collapsed.assistant);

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
    <div className="flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-background text-foreground">
      <div className="flex h-12 shrink-0 items-center gap-1 overflow-hidden border-b border-border/80 px-1.5 sm:gap-2 sm:px-2">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger
              type="button"
              aria-label="Dashboard"
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-muted"
              onClick={() => store.setView("dashboard")}
            >
              <LogoMark className="size-6.5" />
            </TooltipTrigger>
            <TooltipContent>Dashboard</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <strong className="min-w-0 flex-1 truncate text-sm font-semibold" title={scenario?.title ?? "Sandbox"}>{scenario?.title ?? "Sandbox"}</strong>
        {!desktop && <SessionMode text={modeText} className="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground" />}
        {store.interviewLocked && (
          <Button size="sm" variant="outline" className="shrink-0" data-testid="abandon-to-tutor" aria-label="Abandon and open tutor" onClick={() => void store.abandonToTutor()}>
            <span className="sm:hidden">Abandon</span>
            <span className="hidden sm:inline">Abandon and open tutor</span>
          </Button>
        )}
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          <Button size="sm" variant="ghost" aria-label="Undo" onClick={() => store.undo()}>
            <Undo2 className="size-4 sm:hidden" aria-hidden />
            <span className="hidden sm:inline">Undo</span>
          </Button>
          <Button size="sm" variant="ghost" aria-label="Redo" onClick={() => store.redo()}>
            <Redo2 className="size-4 sm:hidden" aria-hidden />
            <span className="hidden sm:inline">Redo</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            data-testid="theme-toggle"
            aria-label={store.theme === "dark" ? "Light" : "Dark"}
            onClick={() => store.setTheme(store.theme === "dark" ? "light" : "dark")}
          >
            {store.theme === "dark" ? <Sun className="size-4 sm:hidden" aria-hidden /> : <Moon className="size-4 sm:hidden" aria-hidden />}
            <span className="hidden sm:inline">{store.theme === "dark" ? "Light" : "Dark"}</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="More"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <MoreHorizontal className="size-4" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => store.setView("progress")}>Progress</DropdownMenuItem>
              <DropdownMenuItem onClick={() => store.setView("concepts")}>Concepts</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-border/80 px-2 py-1 lg:hidden">
        {(["requirements", "canvas", "inspector", "assistant", "simulation"] as const).map((pane) => (
          <Button key={pane} size="sm" variant={mobilePane === pane ? "default" : "ghost"} onClick={() => setMobilePane(pane)}>
            {pane}
          </Button>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <div
          className={`min-h-0 flex-col lg:w-[var(--left-pane)] ${mobilePane === "requirements" ? "flex" : "hidden lg:flex"}`}
          style={{ ["--left-pane"]: `${layout.left}px` } as CSSProperties}
        >
          <div className="flex min-h-0 flex-1 flex-col">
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
                  <p className="text-sm leading-6 text-muted-foreground">{scenario.summary}</p>
                  <ul className="mt-4 space-y-2 text-sm leading-5">
                    {scenario.customerObjectives.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                  <ul className="mt-4 space-y-3">
                    {scenario.requirements.map((requirement) => (
                      <li key={requirement.id} className="text-sm leading-5">
                        <span className="mb-1 block text-[10px] uppercase tracking-wide text-muted-foreground">{requirement.kind}</span>
                        {requirement.text}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-4 text-xs leading-5 text-muted-foreground">{scenario.budget}</p>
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
        {!collapsed.requirements ? (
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
            {modeOnRail && (
              <div className="hidden shrink-0 items-center border-r border-border/70 px-1 lg:flex">
                <SessionMode text={modeText} className="text-[10px] tracking-wide text-muted-foreground [writing-mode:vertical-rl]" />
              </div>
            )}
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
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-xs text-muted-foreground">
                    {modeInCompanion ? <SessionMode text={modeText} /> : <span className="capitalize">{modeText}</span>}
                    <span>{companionTail}</span>
                  </p>
                  <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <input
                      type="checkbox"
                      data-testid="model-opt-in"
                      checked={store.modelOptIn}
                      disabled={!modelConfigured}
                      onChange={(event) => store.setModelOptIn(event.target.checked)}
                    />
                    {modelConfigured ? "Model replies" : "Offline"}
                  </label>
                </div>
                <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-auto">
                  {store.conversation.length === 0 && (
                    <p className="text-sm leading-6 text-muted-foreground">
                      {store.interviewLocked
                        ? "Ask about the prompt, or name a change you want made."
                        : "Ask whether this placement fits the requirement."}
                    </p>
                  )}
                  {store.conversation.map((turn, index) => (
                    <div key={`${turn.role}-${index}`} className={`max-w-[92%] rounded-2xl px-3 py-2 text-sm leading-5 ${turn.role === "user" ? "ml-auto bg-primary text-primary-foreground" : "bg-muted text-foreground"}`}>
                      {turn.text}
                    </div>
                  ))}
                  {store.activity.map((entry) => (
                    <div key={entry.id} className="rounded-xl border border-border/80 px-3 py-2" data-testid="activity-entry">
                      <p className="text-xs text-muted-foreground">
                        {entry.summary} · rev {entry.revision} · {entry.source === "assistant" ? "Assistant" : "You"}
                      </p>
                      <ul className="mt-1 space-y-0.5 text-sm leading-5">
                        {entry.lines.map((line) => <li key={`${entry.id}-${line.text}`}>{line.text}</li>)}
                      </ul>
                    </div>
                  ))}
                  <div ref={conversationEnd} />
                </div>
                <div className="mt-2 flex flex-wrap gap-1" data-testid="suggested-prompts">
                  {prompts.map((prompt) => (
                    <Button key={prompt} size="sm" variant="ghost" onClick={() => void store.askAssistant(prompt)}>
                      {prompt}
                    </Button>
                  ))}
                </div>
                <form
                  className="mt-3 flex gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!message.trim()) return;
                    void store.askAssistant(message);
                    setMessage("");
                  }}
                >
                  <Input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Ask about this design" data-testid="assistant-input" />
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
              <p className="text-[11px] text-muted-foreground">Simulated workload. These numbers are teaching estimates.</p>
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
                <div className="mt-3 space-y-3 text-sm">
                  <p className="flex min-w-0 items-baseline gap-2">
                    <span className={`min-w-0 truncate text-sm font-medium ${active.passed ? "text-emerald-500" : "text-red-400"}`} data-testid="test-outcome">{active.passed ? "Passed" : "Failed"}: {active.name}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">rev {active.simulation.architectureRevision}</span>
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <p className="rounded-lg bg-muted/70 px-2 py-1.5">Throughput {active.simulation.throughput}/s</p>
                    <p className="rounded-lg bg-muted/70 px-2 py-1.5">p95 {active.simulation.p95Ms} ms</p>
                    <p className="rounded-lg bg-muted/70 px-2 py-1.5">Errors {(active.simulation.errorRate * 100).toFixed(1)}%</p>
                    <p className="rounded-lg bg-muted/70 px-2 py-1.5">Availability {(active.simulation.availability * 100).toFixed(1)}%</p>
                  </div>
                  <p className="text-xs text-muted-foreground">Cost ${active.simulation.estimatedCostUsd} · tokens {active.simulation.tokenConsumption} · recovery {active.simulation.recoverySec}s</p>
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
                    <div key={check.label} className="rounded-lg bg-red-500/10 p-2.5 text-xs leading-5" data-testid="failed-check">
                      <p>{check.label}</p>
                      <p>Expected {check.expected}. Actual {check.actual}.</p>
                      <p>Origin: {check.originLabel ?? "path"}. {check.consequence}</p>
                    </div>
                  ))}
                  <div className="h-20">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={active.simulation.timeline}>
                        <XAxis dataKey="t" hide />
                        <YAxis hide />
                        <ChartTooltip />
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
              <p className="text-sm leading-6 text-muted-foreground">Select a component to edit its capacity, or a connection to change how it runs.</p>
            )}
            {store.architecture.nodes.length >= 2 && (
              <Button
                className="mt-4"
                size="sm"
                variant="ghost"
                onClick={() => {
                  const ids = store.architecture.nodes.slice(0, 2).map((node) => node.id);
                  if (ids.length === 2) store.dispatch({ type: "group_components", nodeIds: ids, label: "Group" });
                }}
              >
                Group first two
              </Button>
            )}
          </SectionFrame>
        </div>
      </div>
    </div>
  );
}
