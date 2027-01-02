import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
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
import { openConceptLibrary } from "../concepts/routes";
import { suggestedPrompts } from "../domain/activity";
import { getScenario } from "../scenarios/catalog";
import { useLabStore } from "../store/lab-store";
import { CanvasPanel } from "./CanvasPanel";
import { CompanionPanel } from "./CompanionPanel";
import { EvidenceDock } from "./EvidenceDock";
import { InspectorPanel } from "./InspectorPanel";
import { LogoMark } from "./Logo";
import { clampLayout, DEFAULT_CHOSEN, DEFAULT_LAYOUT, evidenceHeightLimits, layoutForInspector, layoutForWindow, loadLayout, minCanvasHeight, saveLayout, sidePaneMax, type ChosenLayout, type PaneLayout } from "./pane-layout";
import { RequirementsBrief } from "./RequirementsBrief";
import { ResizeHandle } from "./ResizeHandle";
import { SectionFrame } from "./SectionFrame";
import { interviewClock, interviewDiagnosisHidden, visibleOutcome } from "./phase3-presentation";
import { StaleSubmitDialog } from "./StaleSubmitDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { freshnessFor, permittedEvidenceIds, progressStep, publicTestsReady, selectedOutcome, worstFreshness, type ProgressStep } from "./workspace-evidence";

type MobilePane = "requirements" | "canvas" | "inspector" | "assistant" | "simulation";

function TopBarIconButton({
  label,
  interviewLocked,
  testId,
  onClick,
  children,
}: {
  label: string;
  interviewLocked: boolean;
  testId?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        type="button"
        aria-label={label}
        data-testid={testId}
        className={`inline-flex size-8 shrink-0 items-center justify-center rounded-md ${interviewLocked ? "text-background hover:bg-background/10" : "text-foreground hover:bg-muted"}`}
        onClick={onClick}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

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
  const [chosen, setChosen] = useState<ChosenLayout>(() => (typeof window === "undefined" ? DEFAULT_CHOSEN : loadLayout()));
  const [viewport, setViewport] = useState(() => (
    typeof window === "undefined" ? { width: 1440, height: 900 } : { width: window.innerWidth, height: window.innerHeight }
  ));
  const conversationEnd = useRef<HTMLDivElement>(null);
  const dragOrigin = useRef<PaneLayout>(DEFAULT_LAYOUT);
  const selected = store.architecture.nodes.find((node) => node.id === store.selectedNodeId) ?? null;
  const selectedEdge = store.architecture.edges.find((edge) => edge.id === store.selectedEdgeId) ?? null;
  const prompts = suggestedPrompts({
    mode: store.mode,
    interviewLocked: store.interviewLocked && !store.reviewUnlocked,
    scenario: scenario ?? null,
    selectedLabel: selected?.label ?? null,
  });
  const active = visibleOutcome(selectedOutcome(store.results, store.activeResultId, permittedEvidenceIds(scenario, Boolean(store.report))), Boolean(store.report));
  const previous = store.previousResults.find((result) => result.testId === active?.testId);
  const diagnosisHidden = interviewDiagnosisHidden(store.interviewLocked, store.reviewUnlocked);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [abandonOpen, setAbandonOpen] = useState(false);
  const interviewTime = store.interviewLocked && scenario
    ? interviewClock(store.startedAt, scenario.durationMin, nowMs)
    : null;
  const sample = active?.simulation?.nodes.find((node) => node.nodeId === selected?.id);
  const collapsed = store.collapsed;
  const desktop = useDesktopLayout();
  const modeText = sessionModeText(store.interviewLocked, store.reviewUnlocked, store.mode);
  const modelReplies = store.modelOptIn && modelConfigured;
  const companionTail = modeTail(modeText, modelReplies);
  const publicResults = store.results.filter((result) => result.visibility === "public");
  const freshnessByTest = Object.fromEntries((scenario?.publicTests ?? []).map((test) => [
    test.id,
    freshnessFor(
      test.id,
      store.evidenceKeys,
      store.architecture,
      store.seed,
      scenario?.id ?? "",
      store.results.find((result) => result.testId === test.id),
      scenario,
    ),
  ]));
  const freshness = publicResults.length === 0
    ? "current"
    : worstFreshness(publicResults.map((result) => freshnessByTest[result.testId] ?? "stale"));
  const activeFreshness = freshnessFor(active?.testId, store.evidenceKeys, store.architecture, store.seed, scenario?.id ?? "", active, scenario);
  const submitReady = publicTestsReady({
    publicTests: scenario?.publicTests ?? [],
    results: store.results,
    freshnessByTest,
  });
  const step = progressStep({
    nodeCount: store.architecture.nodes.length,
    publicTests: scenario?.publicTests ?? [],
    results: store.results,
    freshness,
  });
  const evidenceStale = publicResults.length > 0 && freshness !== "current";
  const requestSubmit = () => {
    if (evidenceStale) setSubmitChoices(true);
    else submitNow();
  };
  const windowLayout = layoutForWindow(chosen, viewport);
  const shownLayout = desktop && (selected || selectedEdge) ? layoutForInspector(windowLayout, viewport.width) : windowLayout;
  const sideMax = sidePaneMax(viewport.width);
  const bottomLimits = evidenceHeightLimits(viewport.height);

  useEffect(() => {
    const fitViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", fitViewport);
    return () => window.removeEventListener("resize", fitViewport);
  }, []);

  useEffect(() => {
    void modelCompanionAvailable().then(setModelConfigured);
  }, []);

  useEffect(() => {
    conversationEnd.current?.scrollIntoView({ block: "end" });
  }, [store.conversation.length]);

  useEffect(() => {
    if (!store.interviewLocked) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [store.interviewLocked]);

  const commitLayout = (next: ChosenLayout) => {
    setChosen(next);
    saveLayout(next);
  };

  const updateLayout = (patch: Partial<PaneLayout>) => {
    const nextShown = clampLayout({ ...windowLayout, ...patch }, viewport);
    commitLayout({
      ...chosen,
      left: patch.left === undefined ? chosen.left : nextShown.left,
      right: patch.right === undefined ? chosen.right : nextShown.right,
      bottom: patch.bottom === undefined ? chosen.bottom : nextShown.bottom,
    });
  };

  const beginDrag = () => {
    dragOrigin.current = shownLayout;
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
      <div className={`flex min-h-12 shrink-0 flex-wrap items-center gap-1 border-b px-1.5 py-1 sm:gap-2 sm:px-3 lg:h-12 lg:flex-nowrap lg:overflow-hidden lg:py-0 ${store.interviewLocked ? "border-transparent bg-foreground text-background" : "border-border bg-panel"}`}>
        {store.interviewLocked ? (
          <>
            <strong className="shrink-0 text-sm font-semibold">Interview in progress</strong>
            <Button size="sm" variant="ghost" className="shrink-0 text-background hover:bg-background/10 hover:text-background" aria-label="Dashboard" onClick={() => store.setView("dashboard")}>
              Dashboard
            </Button>
          </>
        ) : (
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
        )}
        <strong className="min-w-[6rem] truncate text-sm font-semibold" title={scenario?.title ?? "Sandbox"}>{scenario?.title ?? "Sandbox"}</strong>
        {interviewTime && <span className="ml-auto shrink-0 font-mono text-sm" data-testid="interview-timer">{interviewTime.label}</span>}
        {!desktop && <SessionMode text={modeText} className={`shrink-0 whitespace-nowrap text-[11px] ${store.interviewLocked ? "text-background/80" : "text-muted-foreground"}`} />}
        <ol className={`mx-auto hidden items-center gap-3 text-xs ${store.interviewLocked ? "text-background/70 xl:flex" : "text-ink-3 lg:flex"}`} aria-label="Progress steps">
          {STEPS.map((item) => (
            <li key={item} className={item === step ? `font-medium underline underline-offset-4 ${store.interviewLocked ? "text-background" : "text-foreground"}` : ""}>{item}</li>
          ))}
        </ol>
        <div className={`${interviewTime ? "" : "ml-auto"} flex shrink-0 items-center gap-0.5 sm:gap-1`}>
          <TooltipProvider>
            <TopBarIconButton label="Undo" interviewLocked={store.interviewLocked} onClick={() => store.undo()}>
              <Undo2 className="size-4" aria-hidden />
            </TopBarIconButton>
            <TopBarIconButton label="Redo" interviewLocked={store.interviewLocked} onClick={() => store.redo()}>
              <Redo2 className="size-4" aria-hidden />
            </TopBarIconButton>
            <TopBarIconButton
              label={store.theme === "dark" ? "Light" : "Dark"}
              interviewLocked={store.interviewLocked}
              testId="theme-toggle"
              onClick={() => store.setTheme(store.theme === "dark" ? "light" : "dark")}
            >
              {store.theme === "dark" ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
            </TopBarIconButton>
          </TooltipProvider>
          {scenario && store.mode !== "sandbox" && (
            <Button
              size="sm"
              variant={submitReady ? "default" : "outline"}
              className={store.interviewLocked ? (submitReady ? "bg-background text-foreground hover:bg-background/90" : "border-background/40 bg-transparent text-background hover:bg-background/10 hover:text-background") : ""}
              data-testid="submit-top"
              onClick={requestSubmit}
            >
              Submit
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="More"
              className={`inline-flex size-8 shrink-0 items-center justify-center rounded-md ${store.interviewLocked ? "text-background/80 hover:bg-background/10 hover:text-background" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
            >
              <MoreHorizontal className="size-4" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => store.setView("progress")}>Progress</DropdownMenuItem>
              <DropdownMenuItem onClick={() => { openConceptLibrary(); store.setView("concepts"); }}>Concepts</DropdownMenuItem>
              {store.interviewLocked && (
                <DropdownMenuItem data-testid="abandon-to-tutor" onClick={() => setAbandonOpen(true)}>
                  Abandon and open tutor
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-border/80 px-2 py-1 lg:hidden">
        {([
          ["requirements", "Brief"],
          ["canvas", "Canvas"],
          ["inspector", "Inspector"],
          ["assistant", store.interviewLocked ? "Interviewer" : "Companion"],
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
            inset="comfortable"
          >
            <RequirementsBrief scenario={scenario} onOpenTest={openTest} />
          </SectionFrame>
        </div>
        {!collapsed.requirements && desktop ? (
          <div className="flex self-stretch" onPointerDown={beginDrag}>
            <ResizeHandle
              orientation="vertical"
              label="Resize the left panels"
              testId="resize-left"
              valueNow={shownLayout.left}
              valueMin={200}
              valueMax={sideMax}
              onDrag={(delta) => updateLayout({ left: dragOrigin.current.left + delta })}
              onNudge={(delta) => updateLayout({ left: shownLayout.left + delta })}
              onReset={() => commitLayout({ ...chosen, left: DEFAULT_LAYOUT.left })}
            />
          </div>
        ) : null}
        <div className={`min-h-0 min-w-0 flex-1 flex-col ${mobilePane === "canvas" || mobilePane === "simulation" ? "flex" : "hidden lg:flex"}`}>
          <section
            data-testid="canvas-section"
            className={`min-h-0 min-w-0 flex-1 flex-col ${mobilePane === "canvas" ? "flex" : "hidden lg:flex"}`}
            style={desktop ? { minHeight: minCanvasHeight(viewport.height) } : undefined}
          >
            <CanvasPanel />
          </section>
          {desktop && !collapsed.simulation && (
            <div onPointerDown={beginDrag}>
              <ResizeHandle
                orientation="horizontal"
                label="Resize the lower panels"
                testId="resize-bottom"
                valueNow={shownLayout.bottom}
                valueMin={bottomLimits.min}
                valueMax={bottomLimits.max}
                onDrag={(delta) => updateLayout({ bottom: dragOrigin.current.bottom - delta })}
                onNudge={(delta) => updateLayout({ bottom: shownLayout.bottom - delta })}
                onReset={() => commitLayout({ ...chosen, bottom: null })}
              />
            </div>
          )}
          <div
            className={`min-h-0 ${desktop && !collapsed.simulation ? "shrink-0" : "flex-1"} ${mobilePane === "simulation" ? "flex" : "hidden lg:flex"}`}
            style={{ height: desktop && !collapsed.simulation ? shownLayout.bottom : undefined }}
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
                selectedTestId={store.activeResultId}
                freshness={active ? activeFreshness : "current"}
                evidenceStale={evidenceStale}
                diagnosisHidden={diagnosisHidden}
                justificationOpen={justificationOpen}
                onJustificationOpen={setJustificationOpen}
                onRequestSubmit={requestSubmit}
                submitReady={submitReady}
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
              diagnosisHidden={diagnosisHidden}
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
              valueNow={shownLayout.right}
              valueMin={240}
              valueMax={sideMax}
              onDrag={(delta) => updateLayout({ right: dragOrigin.current.right - delta })}
              onNudge={(delta) => updateLayout({ right: shownLayout.right - delta })}
              onReset={() => commitLayout({ ...chosen, right: DEFAULT_LAYOUT.right })}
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
            title={store.interviewLocked ? "Interviewer" : "Companion"}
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
      <StaleSubmitDialog
        open={submitChoices}
        onOpenChange={setSubmitChoices}
        onRunThenSubmit={() => { store.runAllPublicTests(); submitNow(); }}
        onSubmitAsIs={submitNow}
      />
      <Dialog open={abandonOpen} onOpenChange={setAbandonOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Abandon this interview?</DialogTitle>
            <DialogDescription>The current attempt will close and tutor mode will open.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setAbandonOpen(false)}>Keep interviewing</Button>
            <Button
              size="sm"
              data-testid="confirm-abandon"
              onClick={() => {
                setAbandonOpen(false);
                void store.abandonToTutor();
              }}
            >
              Abandon and open tutor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
