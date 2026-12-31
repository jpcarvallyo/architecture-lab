import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Moon, MoreHorizontal, Redo2, Sun, Undo2 } from "lucide-react";
import { modelCompanionAvailable } from "../ai/companion-client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { suggestedPrompts } from "../domain/activity";
import { getScenario } from "../scenarios/catalog";
import { useLabStore } from "../store/lab-store";
import { CanvasPanel } from "./CanvasPanel";
import { CompanionPanel } from "./CompanionPanel";
import { EvidenceDock } from "./EvidenceDock";
import { InspectorPanel } from "./InspectorPanel";
import { LogoMark } from "./Logo";
import { clampLayout, DEFAULT_LAYOUT, layoutForInspector, loadLayout, saveLayout, type PaneLayout } from "./pane-layout";
import { RequirementsBrief } from "./RequirementsBrief";
import { ResizeHandle } from "./ResizeHandle";
import { SectionFrame } from "./SectionFrame";
import { evidenceFreshness, evidenceIdentity, freshnessFor, progressStep, worstFreshness, type ProgressStep } from "./workspace-evidence";

type MobilePane = "requirements" | "canvas" | "inspector" | "assistant" | "simulation";

const STEPS: ProgressStep[] = ["Understand", "Build", "Test", "Explain"];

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
  const scenario = store.scenarioId ? getScenario(store.scenarioId) ?? null : null;
  const [message, setMessage] = useState("");
  const [modelConfigured, setModelConfigured] = useState(false);
  const [mobilePane, setMobilePane] = useState<MobilePane>("canvas");
  const [justificationOpen, setJustificationOpen] = useState(false);
  const [submitChoices, setSubmitChoices] = useState(false);
  const [layout, setLayout] = useState<PaneLayout>(() => (typeof window === "undefined" ? DEFAULT_LAYOUT : loadLayout()));
  const conversationEnd = useRef<HTMLDivElement>(null);
  const dragOrigin = useRef(layout);
  const selected = store.architecture.nodes.find((node) => node.id === store.selectedNodeId) ?? null;
  const selectedEdge = store.architecture.edges.find((edge) => edge.id === store.selectedEdgeId) ?? null;
  const prompts = suggestedPrompts({
    mode: store.mode,
    interviewLocked: store.interviewLocked && !store.reviewUnlocked,
    scenario: scenario ?? null,
    selectedLabel: selected?.label ?? null,
  });
  const active = store.results.find((result) => result.testId === store.activeResultId) ?? store.results.at(-1);
  const previous = store.previousResults.find((result) => result.testId === active?.testId);
  const sample = active?.simulation.nodes.find((node) => node.nodeId === selected?.id);
  const collapsed = store.collapsed;
  const desktop = useDesktopLayout();
  const modeText = sessionModeText(store.interviewLocked, store.reviewUnlocked, store.mode);
  const modelReplies = store.modelOptIn && modelConfigured;
  const companionTail = modeTail(modeText, modelReplies);
  const publicResults = store.results.filter((result) => result.visibility === "public");
  const freshness = publicResults.length === 0
    ? "current"
    : worstFreshness(publicResults.map((result) => evidenceFreshness(
      store.evidenceKeys[result.testId],
      evidenceIdentity(store.architecture, result.testId, store.seed),
    )));
  const activeFreshness = freshnessFor(active?.testId, store.evidenceKeys, store.architecture, store.seed);
  const step = progressStep({
    nodeCount: store.architecture.nodes.length,
    publicTests: scenario?.publicTests ?? [],
    results: store.results,
    freshness,
  });
  const revision = active?.simulation.architectureRevision ?? store.architecture.revision;
  const evidenceStale = publicResults.length > 0 && freshness !== "current";
  const shownLayout = desktop && (selected || selectedEdge) ? layoutForInspector(layout, window.innerWidth) : layout;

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
    dragOrigin.current = layout;
  };

  const openTest = (testId: string) => {
    store.selectResult(testId);
    setJustificationOpen(false);
    setMobilePane("simulation");
  };

  const submitNow = () => {
    setSubmitChoices(false);
    void store.submit();
  };

  return (
    <div className="flex h-[100dvh] min-h-0 flex-col overflow-hidden bg-background text-foreground">
      <div className="flex h-12 shrink-0 items-center gap-1 overflow-hidden border-b border-border bg-panel px-1.5 sm:gap-2 sm:px-3">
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
        <strong className="min-w-0 truncate text-sm font-semibold" title={scenario?.title ?? "Sandbox"}>{scenario?.title ?? "Sandbox"}</strong>
        {!desktop && <SessionMode text={modeText} className="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground" />}
        <ol className="mx-auto hidden items-center gap-3 text-xs text-ink-3 lg:flex" aria-label="Progress steps">
          {STEPS.map((item) => (
            <li key={item} className={item === step ? "font-medium text-foreground underline underline-offset-4" : ""}>{item}</li>
          ))}
        </ol>
        {store.interviewLocked && (
          <Button size="sm" variant="outline" className="shrink-0" data-testid="abandon-to-tutor" aria-label="Abandon and open tutor" onClick={() => void store.abandonToTutor()}>
            <span className="sm:hidden">Abandon</span>
            <span className="hidden sm:inline">Abandon and open tutor</span>
          </Button>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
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
          {scenario && store.mode !== "sandbox" && (
            <div className="relative">
              <Button
                size="sm"
                onClick={() => {
                  if (evidenceStale) setSubmitChoices((open) => !open);
                  else submitNow();
                }}
              >
                Submit
              </Button>
              {submitChoices && (
                <div className="absolute right-0 z-20 mt-1 w-56 rounded-md border border-border bg-panel p-2 shadow-sm">
                  <Button size="sm" className="w-full" onClick={() => { store.runAllPublicTests(); submitNow(); }}>
                    Run all tests, then submit
                  </Button>
                  <Button size="sm" variant="ghost" className="mt-1 w-full" onClick={submitNow}>
                    Submit as is
                  </Button>
                </div>
              )}
            </div>
          )}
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
        {([
          ["requirements", "Brief"],
          ["canvas", "Canvas"],
          ["inspector", "Inspector"],
          ["assistant", "Companion"],
          ["simulation", "Evidence"],
        ] as const).map(([pane, label]) => (
          <Button key={pane} size="sm" variant={mobilePane === pane ? "default" : "ghost"} onClick={() => setMobilePane(pane)}>
            {label}
          </Button>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          className={`min-h-0 flex-col ${mobilePane === "requirements" ? "flex" : "hidden lg:flex"} ${collapsed.requirements ? "" : "lg:w-[var(--left-pane)]"}`}
          style={{ ["--left-pane"]: `${shownLayout.left}px` } as CSSProperties}
        >
          <SectionFrame
            title="Brief"
            testId="requirements-panel"
            collapsed={Boolean(collapsed.requirements)}
            mobileVisible={mobilePane === "requirements"}
            onToggle={() => store.togglePanel("requirements")}
            className="min-h-0 flex-1"
          >
            <RequirementsBrief scenario={scenario} freshness={freshness} revision={revision} onOpenTest={openTest} />
          </SectionFrame>
        </div>
        {!collapsed.requirements && desktop ? (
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
        <div className={`min-h-0 min-w-0 flex-1 flex-col ${mobilePane === "canvas" || mobilePane === "simulation" ? "flex" : "hidden lg:flex"}`}>
          <section
            data-testid="canvas-section"
            className={`min-h-0 min-w-0 flex-1 flex-col ${mobilePane === "canvas" ? "flex" : "hidden lg:flex"}`}
          >
            <CanvasPanel />
          </section>
          {desktop && !collapsed.simulation && (
            <div onPointerDown={beginDrag}>
              <ResizeHandle
                orientation="horizontal"
                label="Resize the lower panels"
                testId="resize-bottom"
                onDrag={(delta) => updateLayout({ bottom: dragOrigin.current.bottom - delta })}
                onReset={() => updateLayout({ bottom: DEFAULT_LAYOUT.bottom })}
              />
            </div>
          )}
          <div
            className={`min-h-0 flex-1 ${mobilePane === "simulation" ? "flex" : "hidden lg:flex"}`}
            style={{ height: desktop && !collapsed.simulation ? layout.bottom : undefined }}
          >
            <SectionFrame
              title="Evidence"
              testId="simulation-panel"
              collapsed={Boolean(collapsed.simulation)}
              mobileVisible={mobilePane === "simulation"}
              onToggle={() => store.togglePanel("simulation")}
              className="min-h-0 min-w-0 flex-1"
              flush
            >
              <EvidenceDock
                scenario={scenario}
                active={active}
                previous={previous}
                freshness={active ? activeFreshness : "current"}
                justificationOpen={justificationOpen}
                onJustificationOpen={setJustificationOpen}
              />
            </SectionFrame>
          </div>
        </div>
        {!desktop && mobilePane === "inspector" && (
          <div className="min-h-0 flex-1 overflow-auto p-3">
            <InspectorPanel
              node={selected}
              edge={selectedEdge}
              sample={sample}
              onClose={() => { store.selectNode(null); store.selectEdge(null); }}
            />
          </div>
        )}
        {desktop && !collapsed.assistant && (
          <div className="flex self-stretch" onPointerDown={beginDrag}>
            <ResizeHandle
              orientation="vertical"
              label="Resize the companion"
              testId="resize-companion"
              onDrag={(delta) => updateLayout({ right: dragOrigin.current.right - delta })}
              onReset={() => updateLayout({ right: DEFAULT_LAYOUT.right })}
            />
          </div>
        )}
        <div
          className={`min-h-0 ${mobilePane === "assistant" ? "flex" : "hidden lg:flex"} ${collapsed.assistant ? "lg:w-9" : "lg:w-[var(--right-pane)]"}`}
          style={{ ["--right-pane"]: `${shownLayout.right}px` } as CSSProperties}
        >
          {desktop && collapsed.assistant && (
            <div className="flex w-9 flex-col items-center border-l border-border">
              <SessionMode text={modeText} className="mt-2 text-[10px] tracking-wide text-muted-foreground [writing-mode:vertical-rl]" />
            </div>
          )}
          <SectionFrame
            title="Companion"
            testId="assistant-panel"
            collapsed={Boolean(collapsed.assistant)}
            mobileVisible={mobilePane === "assistant"}
            onToggle={() => store.togglePanel("assistant")}
            className="min-h-0 flex-1"
            flush
          >
            <CompanionPanel
              modeText={modeText}
              companionTail={companionTail}
              modeInCompanion={desktop && !collapsed.assistant}
              modelConfigured={modelConfigured}
              prompts={prompts}
              message={message}
              onMessage={setMessage}
              conversationEnd={conversationEnd}
            />
          </SectionFrame>
        </div>
      </div>
    </div>
  );
}
