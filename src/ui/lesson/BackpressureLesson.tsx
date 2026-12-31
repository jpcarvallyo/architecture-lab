import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { TRACK_LABEL, conceptById } from "../../concepts/library";
import { BACKPRESSURE } from "../../learning/backpressure-lesson";
import { hasGuess, shapeGuess, type GuessShape } from "../../learning/guess";
import { fixChartMax } from "../../learning/lab-display";
import { loadProgress, saveProgress } from "../../learning/learning-db";
import {
  emptyProgress,
  finishLesson,
  openLesson,
  reachStep,
  stepAt,
  stepIndex,
  visitStep,
  type LessonProgress,
  type LessonStep,
} from "../../learning/progress";
import {
  LIMITS,
  START,
  explainRun,
  formatWait,
  runQueue,
  solutionFor,
  type QueueSettings,
} from "../../learning/queue-model";
import { useLabStore } from "../../store/lab-store";
import { ConceptHandbook } from "../ConceptHandbook";
import { LessonShell } from "./LessonShell";
import { PREDICT_MAX_WAIT } from "./WaitChart";
import { QueueLab } from "./QueueLab";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

const SHAPES: Array<{ id: GuessShape; label: string }> = [
  { id: "low", label: "Stays low" },
  { id: "level", label: "Levels off" },
  { id: "climb", label: "Keeps climbing" },
];

export function BackpressureLesson({
  onBack,
  onOpen,
}: {
  onBack: () => void;
  onOpen: (id: string) => void;
}) {
  const concept = conceptById(BACKPRESSURE.conceptId);
  const startScenario = useLabStore((state) => state.startScenario);
  const interviewLocked = useLabStore((state) => state.interviewLocked);
  const reviewUnlocked = useLabStore((state) => state.reviewUnlocked);
  const setView = useLabStore((state) => state.setView);
  const reducedMotion = usePrefersReducedMotion();
  const [progress, setProgress] = useState<LessonProgress>(() => emptyProgress(BACKPRESSURE.conceptId));
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<LessonStep>("predict");
  const [reference, setReference] = useState(false);
  const [settings, setSettings] = useState<QueueSettings>(START);
  const [playhead, setPlayhead] = useState(0);
  const [watchDone, setWatchDone] = useState(false);
  const [checked, setChecked] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [lockedNotice, setLockedNotice] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadProgress(BACKPRESSURE.conceptId).then((saved) => {
      if (cancelled) return;
      const opened = openLesson(saved);
      setProgress(opened);
      setChecked(opened.ideasChecked);
      setStep(stepAt(opened.currentStep));
      setWatchDone(opened.furthestStep >= stepIndex("fix") || Boolean(opened.review));
      setReady(true);
      if (opened !== saved) void saveProgress(opened);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const persist = (next: LessonProgress) => {
    setProgress(next);
    void saveProgress(next);
  };

  const startRun = useMemo(() => runQueue(START), []);
  const liveRun = useMemo(() => runQueue(step === "fix" ? settings : START), [settings, step]);
  const explanation = explainRun(settings);

  useEffect(() => {
    if (step !== "watch" || watchDone) return;
    if (reducedMotion) {
      setPlayhead(60);
      setWatchDone(true);
      return;
    }
    setPlayhead(0);
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const next = Math.min(60, ((now - started) / 4000) * 60);
      setPlayhead(next);
      if (next >= 60) {
        setWatchDone(true);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reducedMotion, step, watchDone]);

  const changeSettings = (nextSettings: QueueSettings) => {
    setSettings(nextSettings);
    const found = solutionFor(nextSettings);
    if (!found || progress.fixesFound[found]) return;
    persist({ ...progress, fixesFound: { ...progress.fixesFound, [found]: true } });
  };

  if (!concept) return null;
  if (!ready) {
    return <p className="px-4 py-6 text-sm text-muted-foreground">Opening the lesson…</p>;
  }

  if (reference) {
    return (
      <ConceptHandbook
        concept={concept}
        onBack={() => setReference(false)}
        backLabel="Back to the lesson"
        onOpen={onOpen}
        extraActions={<Button variant="ghost" onClick={onBack}>Concept library</Button>}
        lead={(
          <section className="space-y-3" data-testid="concept-size-limit">
            <h2 className="text-sm font-medium">How to size the limit</h2>
            <p className="font-mono text-sm leading-6">limit = longest wait you accept × jobs finished per second</p>
            <p className="text-sm leading-6">2 s × 120/s = 240 jobs. Anything past 240 would wait too long, so refuse it now.</p>
          </section>
        )}
      />
    );
  }

  const goTo = (next: LessonStep) => {
    const index = stepIndex(next);
    if (index > progress.furthestStep) return;
    persist(visitStep(progress, index));
    setStep(next);
    if (next === "watch") setWatchDone(progress.furthestStep >= stepIndex("fix") || Boolean(progress.review) || reducedMotion);
  };

  const advance = (next: LessonStep) => {
    persist(reachStep(progress, stepIndex(next)));
    setStep(next);
    if (next === "watch") {
      setWatchDone(reducedMotion);
      setPlayhead(reducedMotion ? 60 : 0);
    }
  };

  const heading = headingFor(step, watchDone, progress.guess);
  const labVisible = step === "predict" || step === "watch" || step === "fix";
  const second = step === "watch" ? Math.floor(playhead) : step === "fix" ? 60 : 0;
  const labRun = step === "predict" ? { ...startRun, waiting: startRun.waiting.map(() => 0), waits: startRun.waits.map(() => 0), longestWait: 0 } : liveRun;

  return (
    <LessonShell
      trackLabel={TRACK_LABEL[concept.track]}
      title={concept.title}
      step={step}
      furthestStep={progress.furthestStep}
      heading={heading}
      onStep={goTo}
      onReference={() => setReference(true)}
      onBack={onBack}
      instructions={(
        <Instructions
          step={step}
          progress={progress}
          settings={settings}
          explanation={explanation}
          watchDone={watchDone}
          checked={checked}
          picked={picked}
          lockedNotice={lockedNotice}
          onGuessShape={(shape) => persist({ ...progress, guess: shapeGuess(shape) })}
          onRun={() => advance("watch")}
          onFix={() => advance("fix")}
          onExplain={() => advance("explain")}
          onApply={() => advance("apply")}
          onSettings={changeSettings}
          onExplanation={(explanationText) => persist({ ...progress, explanation: explanationText })}
          onCheck={() => {
            setChecked(true);
            persist({ ...progress, ideasChecked: true });
          }}
          onTick={(id, on) => persist({
            ...progress,
            tickedIdeas: on ? [...new Set([...progress.tickedIdeas, id])] : progress.tickedIdeas.filter((item) => item !== id),
          })}
          onPick={(index) => {
            setPicked((current) => current.includes(index) ? current : [...current, index]);
            if (BACKPRESSURE.apply.options[index]?.correct) persist(finishLesson(progress, new Date()));
          }}
          onScenario={() => {
            if (interviewLocked && !reviewUnlocked) {
              setLockedNotice(true);
              return;
            }
            void startScenario(BACKPRESSURE.scenarioId, "tutor");
          }}
          onLibrary={onBack}
          onReturnAttempt={() => setView("workspace")}
        />
      )}
      lab={labVisible ? (
        <div className={`flex min-w-0 flex-[2.1] flex-col gap-4 ${step === "fix" ? "order-2 min-[640px]:order-none" : ""}`}>
          <QueueLab
            settings={step === "fix" ? settings : START}
            run={step === "fix" || step === "watch" ? liveRun : labRun}
            second={second}
            guess={step === "fix" ? null : progress.guess}
            actual={step === "predict" ? null : liveRun.waits}
            playhead={step === "watch" ? playhead : 60}
            maxWait={step === "fix" ? fixChartMax(liveRun.longestWait) : PREDICT_MAX_WAIT}
            drawable={step === "predict"}
            showGoal={step === "fix"}
            chartCaption={step === "watch" ? (watchDone ? "after 1 min" : `at ${Math.floor(playhead)} s`) : ""}
            onGuess={(guess) => persist({ ...progress, guess })}
          />
          {step === "predict" && hasGuess(progress.guess) && (
            <Button className="h-11 self-start px-5 min-[640px]:hidden" data-testid="lesson-run-phone" onClick={() => advance("watch")}>Run it</Button>
          )}
        </div>
      ) : (
        <ApplyOrExplain
          step={step}
          progress={progress}
          checked={checked}
          picked={picked}
          lockedNotice={lockedNotice}
          onExplanation={(explanationText) => persist({ ...progress, explanation: explanationText })}
          onCheck={() => {
            setChecked(true);
            persist({ ...progress, ideasChecked: true });
          }}
          onTick={(id, on) => persist({
            ...progress,
            tickedIdeas: on ? [...new Set([...progress.tickedIdeas, id])] : progress.tickedIdeas.filter((item) => item !== id),
          })}
          onPick={(index) => {
            setPicked((current) => current.includes(index) ? current : [...current, index]);
            if (BACKPRESSURE.apply.options[index]?.correct) persist(finishLesson(progress, new Date()));
          }}
          onApply={() => advance("apply")}
          onScenario={() => {
            if (interviewLocked && !reviewUnlocked) {
              setLockedNotice(true);
              return;
            }
            void startScenario(BACKPRESSURE.scenarioId, "tutor");
          }}
          onLibrary={onBack}
          onReturnAttempt={() => setView("workspace")}
        />
      )}
    />
  );
}

function headingFor(step: LessonStep, watchDone: boolean, guess: number[] | null): string {
  if (step === "predict") return BACKPRESSURE.predict.heading;
  if (step === "watch") {
    if (!watchDone) return BACKPRESSURE.watch.running;
    return (guess?.[60] ?? 0) >= 105 ? BACKPRESSURE.watch.guessedClose : BACKPRESSURE.watch.guessedLow;
  }
  if (step === "fix") return BACKPRESSURE.fix.heading;
  if (step === "explain") return BACKPRESSURE.explain.heading;
  return BACKPRESSURE.apply.heading;
}

function Instructions(props: {
  step: LessonStep;
  progress: LessonProgress;
  settings: QueueSettings;
  explanation: string;
  watchDone: boolean;
  checked: boolean;
  picked: number[];
  lockedNotice: boolean;
  onGuessShape: (shape: GuessShape) => void;
  onRun: () => void;
  onFix: () => void;
  onExplain: () => void;
  onApply: () => void;
  onSettings: (settings: QueueSettings) => void;
  onExplanation: (value: string) => void;
  onCheck: () => void;
  onTick: (id: string, on: boolean) => void;
  onPick: (index: number) => void;
  onScenario: () => void;
  onLibrary: () => void;
  onReturnAttempt: () => void;
}) {
  if (props.step === "predict") {
    return (
      <>
        <p className="text-[15px] leading-relaxed text-muted-foreground">{BACKPRESSURE.predict.setup}</p>
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          <b className="font-semibold text-foreground">Draw your guess on the chart:</b> how long does a new job wait, over the next minute?
        </p>
        <div className="flex flex-col gap-2">
          <span className="text-muted-foreground">Or start from a shape</span>
          <div role="group" aria-label="Guess shapes" className="flex overflow-hidden rounded-md border border-line-strong">
            {SHAPES.map((shape) => (
              <button
                key={shape.id}
                type="button"
                className="min-h-9 flex-1 px-1.5 text-center text-sm hover:bg-muted focus-visible:bg-muted"
                onClick={() => props.onGuessShape(shape.id)}
              >
                {shape.label}
              </button>
            ))}
          </div>
        </div>
        {hasGuess(props.progress.guess) && (
          <Button className="h-11 self-start px-5 max-[639px]:hidden" data-testid="lesson-run" onClick={props.onRun}>Run it</Button>
        )}
      </>
    );
  }

  if (props.step === "watch") {
    if (!props.watchDone) return <p className="text-[15px] text-muted-foreground">The guess stays on the chart while the minute plays.</p>;
    const guessed = props.progress.guess?.[60] ?? 0;
    return (
      <>
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          You guessed {formatWait(guessed)}. After one minute, a new job waits {formatWait(runQueue(START).longestWait)}, and it’s still climbing.
        </p>
        <p className="text-[15px] leading-relaxed text-muted-foreground">{BACKPRESSURE.watch.why}</p>
        <Button className="h-11 self-start px-5" onClick={props.onFix}>Now fix it</Button>
      </>
    );
  }

  if (props.step === "fix") {
    const foundCount = Number(props.progress.fixesFound.limit) + Number(props.progress.fixesFound.workers);
    return (
      <>
        <p className="text-[15px] leading-relaxed text-muted-foreground">{BACKPRESSURE.fix.task}</p>
        <FixControls settings={props.settings} onSettings={props.onSettings} />
        <p className="text-sm leading-6" aria-live="polite">{props.explanation}</p>
        {props.progress.fixesFound.limit && <p className="text-sm">{BACKPRESSURE.fix.found.limit}</p>}
        {props.progress.fixesFound.workers && <p className="text-sm">{BACKPRESSURE.fix.found.workers}</p>}
        {foundCount < 2 && <p className="text-sm text-muted-foreground">{BACKPRESSURE.fix.notFound}</p>}
        {foundCount > 0 && <Button className="h-11 self-start px-5" onClick={props.onExplain}>Explain it</Button>}
      </>
    );
  }

  if (props.step === "explain") {
    return (
      <>
        <p className="text-[15px] leading-relaxed text-muted-foreground">{BACKPRESSURE.explain.task}</p>
        {props.checked && <p className="text-[15px] leading-relaxed text-muted-foreground">{BACKPRESSURE.explain.check}</p>}
        {props.checked && <Button className="h-11 self-start px-5" onClick={props.onApply}>Try it somewhere new</Button>}
      </>
    );
  }

  return (
    <>
      <p className="text-[15px] leading-relaxed text-muted-foreground">{BACKPRESSURE.apply.setup}</p>
      <p className="text-[15px] leading-relaxed text-muted-foreground">{BACKPRESSURE.apply.question}</p>
    </>
  );
}

function ApplyOrExplain(props: {
  step: LessonStep;
  progress: LessonProgress;
  checked: boolean;
  picked: number[];
  lockedNotice: boolean;
  onExplanation: (value: string) => void;
  onCheck: () => void;
  onTick: (id: string, on: boolean) => void;
  onPick: (index: number) => void;
  onApply: () => void;
  onScenario: () => void;
  onLibrary: () => void;
  onReturnAttempt: () => void;
}) {
  if (props.step === "explain") {
    const longEnough = props.progress.explanation.trim().length >= BACKPRESSURE.explain.minimumLength;
    return (
      <section className="flex min-w-0 flex-[2.1] flex-col gap-4">
        <label className="text-sm font-medium" htmlFor="lesson-explanation">Your explanation</label>
        <Textarea
          id="lesson-explanation"
          data-testid="lesson-explanation"
          className="min-h-40"
          value={props.progress.explanation}
          onChange={(event) => props.onExplanation(event.target.value)}
        />
        {!props.checked && (
          <div className="flex flex-wrap items-center gap-3">
            <Button className="h-11 px-5" variant="secondary" disabled={!longEnough} onClick={props.onCheck}>Check it against the key ideas</Button>
            {!longEnough && <span className="text-sm text-muted-foreground">A sentence or two is enough.</span>}
          </div>
        )}
        {props.checked && (
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Did you get these across?</legend>
            {BACKPRESSURE.ideas.map((idea) => (
              <label key={idea.id} className="flex items-start gap-3 text-sm leading-6">
                <Checkbox
                  checked={props.progress.tickedIdeas.includes(idea.id)}
                  onCheckedChange={(value) => props.onTick(idea.id, value === true)}
                />
                <span>{idea.text}</span>
              </label>
            ))}
          </fieldset>
        )}
      </section>
    );
  }

  const finished = BACKPRESSURE.apply.options.some((option, index) => option.correct && props.picked.includes(index));
  return (
    <section className="flex min-w-0 flex-[2.1] flex-col gap-3">
      {BACKPRESSURE.apply.options.map((option, index) => {
        const open = props.picked.includes(index);
        return (
          <button
            key={option.text}
            type="button"
            aria-pressed={open}
            className={`rounded-lg border px-4 py-3 text-left ${open ? "border-foreground" : "border-border"}`}
            onClick={() => props.onPick(index)}
          >
            <span className="block font-medium">{option.text}</span>
            {open && <span className="mt-2 block text-sm leading-6 text-muted-foreground">{option.reply}</span>}
          </button>
        );
      })}
      {finished && (
        <div className="mt-4 space-y-3 border-t border-border pt-4">
          <h3 className="text-xl font-semibold">You’ll see backpressure again tomorrow.</h3>
          <p className="text-sm leading-6 text-muted-foreground">
            One question, from memory, with a new situation. It will start with how to size the limit, which you left out.
            Get it right and the gap grows to 4 days, then 10.
          </p>
          {props.lockedNotice ? (
            <p className="text-sm text-load" data-testid="lesson-locked-notice">
              A formal interview is locked. Return to the workspace to continue it, or abandon it before switching to tutor mode.
              <Button className="ml-2" size="sm" variant="outline" onClick={props.onReturnAttempt}>Return to attempt</Button>
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button data-testid="lesson-use-scenario" onClick={props.onScenario}>Use it in Document processing</Button>
              <Button variant="outline" onClick={props.onLibrary}>Back to concepts</Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function FixControls({ settings, onSettings }: { settings: QueueSettings; onSettings: (settings: QueueSettings) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <span>Workers at 40/s each</span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" aria-label="Fewer workers" onClick={() => onSettings({ ...settings, workers: Math.max(1, settings.workers - 1) })}>−</Button>
          <span className="w-6 text-center font-mono">{settings.workers}</span>
          <Button variant="outline" size="sm" aria-label="More workers" onClick={() => onSettings({ ...settings, workers: Math.min(12, settings.workers + 1) })}>+</Button>
        </div>
      </div>
      <fieldset>
        <legend className="mb-1 text-sm">Queue limit</legend>
        <div className="flex overflow-hidden rounded-md border border-line-strong">
          {LIMITS.map((limit) => (
            <button
              key={String(limit)}
              type="button"
              aria-pressed={settings.limit === limit}
              className={`min-h-9 flex-1 px-1 text-sm ${settings.limit === limit ? "bg-primary text-primary-foreground" : ""}`}
              onClick={() => onSettings({ ...settings, limit })}
            >
              {limit === null ? "None" : limit}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-sm">Traffic</legend>
        <div className="flex overflow-hidden rounded-md border border-line-strong">
          <button type="button" aria-pressed={settings.traffic === "steady"} className={`min-h-9 flex-1 text-sm ${settings.traffic === "steady" ? "bg-primary text-primary-foreground" : ""}`} onClick={() => onSettings({ ...settings, traffic: "steady" })}>Steady 400/s</button>
          <button type="button" aria-pressed={settings.traffic === "burst"} className={`min-h-9 flex-1 text-sm ${settings.traffic === "burst" ? "bg-primary text-primary-foreground" : ""}`} onClick={() => onSettings({ ...settings, traffic: "burst" })}>10 s burst, then 60/s</button>
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={settings.retry} onCheckedChange={(value) => onSettings({ ...settings, retry: value === true })} />
        Refused jobs try again, up to 3 times
      </label>
    </div>
  );
}
