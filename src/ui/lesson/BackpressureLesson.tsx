import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { TRACK_LABEL, conceptById } from "../../concepts/library";
import { BACKPRESSURE } from "../../learning/backpressure-lesson";
import { hasGuess, shapeGuess, type GuessShape } from "../../learning/guess";
import { fixChartMax } from "../../learning/lab-display";
import {
  OFFLINE_MISS,
  describeScreen,
  dispatchAnswer,
  historicalAnswer,
  matchQuestion,
  questionsFor,
  renderValidatedFacts,
  stampFor,
  type TutorScreen,
} from "../../learning/lesson-tutor";
import { discoveryAfterChange } from "../../learning/tutor-discovery";
import { applyTutorPatch, proposalMayApply } from "../../learning/tutor-proposal";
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
  runQueue,
  type QueueSettings,
  type Solution,
} from "../../learning/queue-model";
import { lessonGradeAvailable } from "../../ai/companion-client";
import { useLabStore } from "../../store/lab-store";
import { ConceptHandbook } from "../ConceptHandbook";
import { ExplainGradePanel } from "./ExplainGradePanel";
import { LessonGradeOptIn } from "./LessonGradeOptIn";
import { LessonShell } from "./LessonShell";
import { LessonTutorPanel, type TutorTurn } from "./LessonTutorPanel";
import { useExplainGrade, type ExplainGradeView } from "./useExplainGrade";
import { PREDICT_MAX_WAIT } from "./WaitChart";
import { QueueLab } from "./QueueLab";
import { SpokenAnswerMic } from "./SpokenAnswerMic";
import { endingReviewSentence, watchDoneCopy } from "./lesson-copy";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";
import { startWatchClock } from "./watch-clock";

const EXPLANATION_SAVE_MS = 400;

const SHAPES: Array<{ id: GuessShape; label: string }> = [
  { id: "low", label: "Stays low" },
  { id: "level", label: "Levels off" },
  { id: "climb", label: "Keeps climbing" },
];

export function BackpressureLesson({
  onBack,
  onOpen,
  reference = false,
  onReference,
  onCloseReference,
}: {
  onBack: () => void;
  onOpen: (id: string) => void;
  reference?: boolean;
  onReference?: () => void;
  onCloseReference?: () => void;
}) {
  const concept = conceptById(BACKPRESSURE.conceptId);
  const startScenario = useLabStore((state) => state.startScenario);
  const interviewLocked = useLabStore((state) => state.interviewLocked);
  const reviewUnlocked = useLabStore((state) => state.reviewUnlocked);
  const modelOptIn = useLabStore((state) => state.modelOptIn);
  const setModelOptIn = useLabStore((state) => state.setModelOptIn);
  const setView = useLabStore((state) => state.setView);
  const reducedMotion = usePrefersReducedMotion();
  const [progress, setProgress] = useState<LessonProgress>(() => emptyProgress(BACKPRESSURE.conceptId));
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<LessonStep>("predict");
  const [localReference, setLocalReference] = useState(false);
  const showingReference = onReference ? reference : localReference;
  const [settings, setSettings] = useState<QueueSettings>(START);
  const [settingsPast, setSettingsPast] = useState<QueueSettings[]>([]);
  const [tutorGeneration, setTutorGeneration] = useState(0);
  const [playhead, setPlayhead] = useState(0);
  const [watchDone, setWatchDone] = useState(false);
  const [checked, setChecked] = useState(false);
  const [checkedExplanation, setCheckedExplanation] = useState("");
  const explainGrade = useExplainGrade(modelOptIn);
  const [gradingAvailable, setGradingAvailable] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [lockedNotice, setLockedNotice] = useState(false);
  const [tutorOpen, setTutorOpen] = useState(false);
  const [tutorTurns, setTutorTurns] = useState<TutorTurn[]>([]);
  const [tutorDraft, setTutorDraft] = useState("");
  const [tutorThinking, setTutorThinking] = useState(false);
  const tutorButtonRef = useRef<HTMLButtonElement>(null);
  const tutorSeq = useRef(0);
  const requestEpoch = useRef(0);
  const assistedDiscoveries = useRef(new Set<Solution>());
  const progressRef = useRef(progress);
  const explanationTimer = useRef<number>(0);
  const loadedRef = useRef(false);
  const interviewClosed = interviewLocked && !reviewUnlocked;
  const [lockRevoked, setLockRevoked] = useState(false);
  const [referenceRevoked, setReferenceRevoked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadProgress(BACKPRESSURE.conceptId).then((saved) => {
      if (cancelled) return;
      const opened = openLesson(saved);
      progressRef.current = opened;
      setProgress(opened);
      setChecked(opened.ideasChecked);
      setCheckedExplanation(opened.ideasChecked ? opened.explanation : "");
      setStep(stepAt(opened.currentStep));
      const watchAlreadyDone = opened.furthestStep >= stepIndex("fix") || Boolean(opened.review);
      setWatchDone(watchAlreadyDone);
      if (watchAlreadyDone) setPlayhead(60);
      loadedRef.current = true;
      setReady(true);
      if (opened !== saved) void saveProgress(opened);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (step !== "explain") return;
    void lessonGradeAvailable().then(setGradingAvailable);
  }, [step]);

  if (interviewClosed && tutorOpen) setTutorOpen(false);
  if (interviewClosed && !lockRevoked) {
    setLockRevoked(true);
    setTutorGeneration((generation) => generation + 1);
  }
  if (!interviewClosed && lockRevoked) setLockRevoked(false);
  if (showingReference && !referenceRevoked) {
    setReferenceRevoked(true);
    setTutorGeneration((generation) => generation + 1);
  }
  if (!showingReference && referenceRevoked) setReferenceRevoked(false);

  useEffect(() => () => {
    requestEpoch.current += 1;
  }, []);

  const invalidateTutorRequests = () => {
    requestEpoch.current += 1;
    setTutorThinking(false);
  };

  const persist = (next: LessonProgress) => {
    progressRef.current = next;
    setProgress(next);
    void saveProgress(next);
  };

  const flushExplanation = () => {
    window.clearTimeout(explanationTimer.current);
    explanationTimer.current = 0;
    if (!loadedRef.current) return;
    void saveProgress(progressRef.current);
  };

  const persistExplanation = (explanationText: string) => {
    const next = { ...progressRef.current, explanation: explanationText };
    progressRef.current = next;
    setProgress(next);
    window.clearTimeout(explanationTimer.current);
    explanationTimer.current = window.setTimeout(() => {
      explanationTimer.current = 0;
      void saveProgress(progressRef.current);
    }, EXPLANATION_SAVE_MS);
  };

  useEffect(() => {
    const flush = () => flushExplanation();
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      flush();
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  const startRun = useMemo(() => runQueue(START), []);
  const liveRun = useMemo(() => runQueue(step === "fix" ? settings : START), [settings, step]);
  const explanation = explainRun(settings);

  const watchFinished = watchDone || (step === "watch" && reducedMotion);

  useEffect(() => {
    if (step !== "watch" || watchDone || reducedMotion) return;
    return startWatchClock(setPlayhead, () => {
      setPlayhead(60);
      setWatchDone(true);
    });
  }, [reducedMotion, step, watchDone]);

  const applySettings = (nextSettings: QueueSettings, source: "learner" | "tutor") => {
    setSettings(nextSettings);
    setTutorGeneration((generation) => generation + 1);
    invalidateTutorRequests();
    const discovery = discoveryAfterChange({
      settings: nextSettings,
      alreadyFound: progressRef.current.fixesFound,
      assisted: assistedDiscoveries.current,
      source,
    });
    assistedDiscoveries.current = discovery.assisted;
    if (!discovery.award) return;
    persist({ ...progressRef.current, fixesFound: { ...progressRef.current.fixesFound, [discovery.award]: true } });
  };

  const changeSettings = (nextSettings: QueueSettings) => {
    setSettingsPast((past) => [...past, settings]);
    applySettings(nextSettings, "learner");
  };

  const undoSettings = () => {
    const previous = settingsPast.at(-1);
    if (!previous) return;
    setSettingsPast((past) => past.slice(0, -1));
    setSettings(previous);
    setTutorGeneration((generation) => generation + 1);
    invalidateTutorRequests();
  };

  const showTutorSettings = (patch: Partial<QueueSettings>, generation: number) => {
    if (!proposalMayApply({
      proposalGeneration: generation,
      currentGeneration: tutorGeneration,
      step,
      interviewClosed,
      referenceOpen: showingReference,
    })) return;
    const next = applyTutorPatch(settings, patch);
    if (!next) return;
    setSettingsPast((past) => [...past, settings]);
    applySettings(next, "tutor");
  };

  if (!concept) return null;
  if (!ready) {
    return <p className="px-4 py-6 text-sm text-muted-foreground">Opening the lesson…</p>;
  }

  if (showingReference) {
    return (
      <ConceptHandbook
        concept={concept}
        builtInTutorOnly
        onBack={() => (onCloseReference ? onCloseReference() : setLocalReference(false))}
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
    flushExplanation();
    persist(visitStep(progressRef.current, index));
    setStep(next);
    setTutorGeneration((generation) => generation + 1);
    invalidateTutorRequests();
    if (next === "watch") {
      const done = progress.furthestStep >= stepIndex("fix") || Boolean(progress.review) || reducedMotion;
      setWatchDone(done);
      setPlayhead(done ? 60 : 0);
    }
  };

  const advance = (next: LessonStep) => {
    flushExplanation();
    persist(reachStep(progressRef.current, stepIndex(next)));
    setStep(next);
    setTutorGeneration((generation) => generation + 1);
    invalidateTutorRequests();
    if (next === "watch") {
      setWatchDone(reducedMotion);
      setPlayhead(reducedMotion ? 60 : 0);
    }
  };

  const heading = headingFor(step, watchFinished, progress.guess);
  const labVisible = step === "predict" || step === "watch" || step === "fix";
  const shownPlayhead = watchFinished ? 60 : playhead;
  const second = step === "watch" ? Math.floor(shownPlayhead) : step === "fix" ? 60 : 0;
  const labRun = step === "predict" ? { ...startRun, waiting: startRun.waiting.map(() => 0), waits: startRun.waits.map(() => 0), longestWait: 0 } : liveRun;
  const tutorScreen: TutorScreen = {
    step,
    settings: step === "fix" ? settings : START,
    pickedRight: BACKPRESSURE.apply.options.some((option, index) => option.correct && picked.includes(index)),
    playhead: shownPlayhead,
    watchDone: watchFinished,
  };
  const tutorOnScreen = describeScreen(tutorScreen);
  const tutorSettingsKey = stampFor(tutorScreen);

  const pushTutorTurn = (question: string, screen: TutorScreen, answer: { text: string; back?: string; show?: TutorTurn["show"] }) => {
    tutorSeq.current += 1;
    setTutorTurns((current) => [...current, {
      id: `tutor-${tutorSeq.current}`,
      question,
      stamp: stampFor(screen),
      answer: answer.text,
      back: answer.back,
      show: screen.step === "fix" ? answer.show : undefined,
      settingsKey: stampFor(screen),
      generation: tutorGeneration,
      step: screen.step,
      watchDone: Boolean(screen.watchDone),
      playhead: screen.playhead,
    }]);
  };

  const checkExplanation = () => {
    setChecked(true);
    setCheckedExplanation(progressRef.current.explanation);
    persist({ ...progressRef.current, ideasChecked: true });
    explainGrade.start({
      conceptId: BACKPRESSURE.conceptId,
      answer: progressRef.current.explanation,
      ideas: BACKPRESSURE.ideas.map((idea) => ({ id: idea.id, text: idea.text })),
      interviewLocked: interviewClosed,
    });
  };

  const askTutor = (raw: string) => {
    const question = raw.trim();
    if (!question || interviewClosed || tutorThinking) return;
    const screen = tutorScreen;
    const matched = matchQuestion(question, screen);
    if (matched) {
      const answer = dispatchAnswer(matched, screen);
      const asked = questionsFor(screen).find((item) => item.id === matched)?.text ?? question;
      pushTutorTurn(asked, screen, answer ?? { text: OFFLINE_MISS });
      setTutorDraft("");
      return;
    }
    pushTutorTurn(question, screen, { text: OFFLINE_MISS });
    setTutorDraft("");
  };

  const visibleTutorTurns = tutorTurns.map((turn) => {
    const answer = historicalAnswer({
      step: turn.step ?? step,
      answer: turn.answer,
      watchDone: turn.watchDone,
      playhead: turn.playhead,
    }, tutorScreen);
    const hidden = answer !== turn.answer;
    return hidden ? { ...turn, answer, back: undefined, show: undefined } : turn;
  });

  return (
    <LessonShell
      trackLabel={TRACK_LABEL[concept.track]}
      title={concept.title}
      step={step}
      furthestStep={progress.furthestStep}
      heading={heading}
      onStep={goTo}
      onReference={() => {
        invalidateTutorRequests();
        setTutorGeneration((generation) => generation + 1);
        if (onReference) onReference();
        else setLocalReference(true);
      }}
      onBack={onBack}
      tutorOpen={tutorOpen && !interviewClosed}
      onTutorToggle={interviewClosed ? undefined : () => {
        setTutorOpen((open) => {
          if (open) invalidateTutorRequests();
          return !open;
        });
      }}
      tutorButtonRef={tutorButtonRef}
      tutor={interviewClosed ? undefined : (
        <LessonTutorPanel
          onScreen={`${tutorOnScreen}. ${renderValidatedFacts(tutorScreen)}`}
          settingsKey={tutorSettingsKey}
          generation={tutorGeneration}
          settings={tutorScreen.settings}
          turns={visibleTutorTurns}
          suggestions={questionsFor(tutorScreen)}
          draft={tutorDraft}
          thinking={tutorThinking}
          showButtons={step === "fix"}
          onDraft={setTutorDraft}
          onAsk={() => askTutor(tutorDraft)}
          onSuggest={(text) => askTutor(text)}
          onShow={(partial, generation) => showTutorSettings(partial, generation)}
        />
      )}
      instructions={(
        <Instructions
          step={step}
          progress={progress}
          settings={settings}
          explanation={explanation}
          watchDone={watchFinished}
          checked={checked}
          picked={picked}
          lockedNotice={lockedNotice}
          onGuessShape={(shape) => persist({ ...progressRef.current, guess: shapeGuess(shape) })}
          onRun={() => advance("watch")}
          onFix={() => advance("fix")}
          onExplain={() => advance("explain")}
          onApply={() => advance("apply")}
          onSettings={changeSettings}
          onUndoSettings={undoSettings}
          canUndoSettings={settingsPast.length > 0}
          onExplanation={persistExplanation}
          onCheck={checkExplanation}
          onTick={(id, on) => persist({
            ...progressRef.current,
            tickedIdeas: on ? [...new Set([...progressRef.current.tickedIdeas, id])] : progressRef.current.tickedIdeas.filter((item) => item !== id),
          })}
          onPick={(index) => {
            setPicked((current) => current.includes(index) ? current : [...current, index]);
            if (BACKPRESSURE.apply.options[index]?.correct) persist(finishLesson(progressRef.current, new Date()));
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
            playhead={step === "watch" ? shownPlayhead : 60}
            maxWait={step === "fix" ? fixChartMax(liveRun.longestWait) : PREDICT_MAX_WAIT}
            drawable={step === "predict"}
            showGoal={step === "fix"}
            chartCaption={step === "watch" ? (watchFinished ? "after 1 min" : `at ${Math.floor(shownPlayhead)} s`) : ""}
            onGuess={(guess) => persist({ ...progressRef.current, guess })}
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
          checkedExplanation={checkedExplanation}
          picked={picked}
          lockedNotice={lockedNotice}
          onExplanation={persistExplanation}
          onCheck={checkExplanation}
          gradeView={explainGrade.view}
          gradingAvailable={gradingAvailable}
          modelOptIn={modelOptIn}
          onModelOptIn={setModelOptIn}
          onTick={(id, on) => persist({
            ...progressRef.current,
            tickedIdeas: on ? [...new Set([...progressRef.current.tickedIdeas, id])] : progressRef.current.tickedIdeas.filter((item) => item !== id),
          })}
          onPick={(index) => {
            setPicked((current) => current.includes(index) ? current : [...current, index]);
            if (BACKPRESSURE.apply.options[index]?.correct) persist(finishLesson(progressRef.current, new Date()));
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

function endingSentence(tickedIdeas: string[]): string {
  const sentence = endingReviewSentence(tickedIdeas);
  return sentence ? ` ${sentence}` : "";
}

function headingFor(step: LessonStep, watchDone: boolean, guess: number[] | null): string {
  if (step === "predict") return BACKPRESSURE.predict.heading;
  if (step === "watch") {
    if (!watchDone) return BACKPRESSURE.watch.running;
    return watchDoneCopy(guess).heading;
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
  onUndoSettings: () => void;
  canUndoSettings: boolean;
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
    const guessed = watchDoneCopy(props.progress.guess).guessSentence;
    return (
      <>
        {guessed && <p className="text-[15px] leading-relaxed text-muted-foreground">{guessed}</p>}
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
        <FixControls settings={props.settings} onSettings={props.onSettings} onUndo={props.onUndoSettings} canUndo={props.canUndoSettings} />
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
  checkedExplanation: string;
  picked: number[];
  lockedNotice: boolean;
  onExplanation: (value: string) => void;
  onCheck: () => void;
  gradeView: ExplainGradeView;
  gradingAvailable: boolean;
  modelOptIn: boolean;
  onModelOptIn: (value: boolean) => void;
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
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <label className="text-sm font-medium" htmlFor="lesson-explanation">Your explanation</label>
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <LessonGradeOptIn
              available={props.gradingAvailable}
              modelOptIn={props.modelOptIn}
              onModelOptIn={props.onModelOptIn}
            />
            <SpokenAnswerMic value={props.progress.explanation} onChange={props.onExplanation} />
          </div>
        </div>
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
        {props.checked && props.progress.explanation !== props.checkedExplanation && (
          <Button className="h-11 self-start px-5" variant="secondary" disabled={!longEnough} onClick={props.onCheck}>
            Check again
          </Button>
        )}
        {props.checked && (
          <>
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
            <ExplainGradePanel
              view={props.gradeView}
              ideas={BACKPRESSURE.ideas.map((idea) => ({ id: idea.id, text: idea.text }))}
            />
          </>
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
            One question, from memory, with a new situation.{endingSentence(props.progress.tickedIdeas)} Get it right and the gap grows to 4 days, then 10.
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

function FixControls({
  settings,
  onSettings,
  onUndo,
  canUndo,
}: {
  settings: QueueSettings;
  onSettings: (settings: QueueSettings) => void;
  onUndo: () => void;
  canUndo: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <Button type="button" variant="outline" size="sm" className="self-start" data-testid="lesson-settings-undo" disabled={!canUndo} onClick={onUndo}>
        Undo
      </Button>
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
