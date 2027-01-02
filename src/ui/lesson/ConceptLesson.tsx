import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { lessonGradeAvailable, modelCompanionAvailable, requestLessonReply } from "../../ai/companion-client";
import { CONCEPTS, TRACK_LABEL, conceptById } from "../../concepts/library";
import { drillFor, type ConceptDrill } from "../../learning/concept-drills";
import { questionFor } from "../../learning/concept-questions";
import {
  answerDrillTutor,
  describeDrillScreen,
  drillModelConcept,
  drillTutorQuestions,
  drillTutorStamp,
  visibleDrillText,
  type DrillTutorScreen,
} from "../../learning/concept-lesson-tutor";
import { handbookCallbackIsCurrent } from "../../learning/handbook-request";
import { loadProgress, saveProgress } from "../../learning/learning-db";
import { MODEL_MISS, OFFLINE_MISS, lessonModelReply } from "../../learning/lesson-tutor";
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
import { useLabStore } from "../../store/lab-store";
import { ConceptHandbook } from "../ConceptHandbook";
import { ExplainGradePanel } from "./ExplainGradePanel";
import { LessonGradeOptIn } from "./LessonGradeOptIn";
import { LessonShell } from "./LessonShell";
import { LessonTutorPanel, type TutorTurn } from "./LessonTutorPanel";
import { SpokenAnswerMic } from "./SpokenAnswerMic";
import { useExplainGrade, type ExplainGradeView } from "./useExplainGrade";

const EXPLANATION_SAVE_MS = 400;
const EXPLAIN_MIN = 40;

function resultTone(correct: boolean) {
  return correct ? "text-ok" : "text-fail";
}

export function ConceptLesson({
  conceptId,
  onBack,
  onOpen,
  reference = false,
  onReference,
  onCloseReference,
}: {
  conceptId: string;
  onBack: () => void;
  onOpen: (id: string) => void;
  reference?: boolean;
  onReference?: () => void;
  onCloseReference?: () => void;
}) {
  const concept = conceptById(conceptId);
  const drill = drillFor(conceptId);
  const interviewLocked = useLabStore((state) => state.interviewLocked);
  const reviewUnlocked = useLabStore((state) => state.reviewUnlocked);
  const modelOptIn = useLabStore((state) => state.modelOptIn);
  const setModelOptIn = useLabStore((state) => state.setModelOptIn);
  const interviewClosed = interviewLocked && !reviewUnlocked;
  const [progress, setProgress] = useState<LessonProgress>(() => emptyProgress(conceptId));
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<LessonStep>("predict");
  const [tutorOpen, setTutorOpen] = useState(false);
  const [tutorTurns, setTutorTurns] = useState<TutorTurn[]>([]);
  const [tutorDraft, setTutorDraft] = useState("");
  const [tutorThinking, setTutorThinking] = useState(false);
  const [modelAvailable, setModelAvailable] = useState(false);
  const [gradingAvailable, setGradingAvailable] = useState(false);
  const [liveMessage, setLiveMessage] = useState("");
  const explainGrade = useExplainGrade(modelOptIn);
  const [checkedExplanation, setCheckedExplanation] = useState("");
  const tutorButtonRef = useRef<HTMLButtonElement>(null);
  const tutorSeq = useRef(0);
  const requestEpoch = useRef(0);
  const progressRef = useRef(progress);
  const explanationTimer = useRef(0);
  const loadedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void loadProgress(conceptId).then((saved) => {
      if (cancelled) return;
      const opened = openLesson(saved);
      progressRef.current = opened;
      setProgress(opened);
      setCheckedExplanation(opened.ideasChecked ? opened.explanation : "");
      setStep(stepAt(opened.currentStep));
      loadedRef.current = true;
      setReady(true);
      if (opened !== saved) void saveProgress(opened);
    });
    return () => {
      cancelled = true;
    };
  }, [conceptId]);

  useEffect(() => {
    void modelCompanionAvailable().then(setModelAvailable);
  }, []);

  useEffect(() => {
    if (step !== "explain") return;
    void lessonGradeAvailable().then(setGradingAvailable);
  }, [step]);

  if (interviewClosed && tutorOpen) setTutorOpen(false);
  if (!modelOptIn && tutorThinking) setTutorThinking(false);

  useEffect(() => () => {
    requestEpoch.current += 1;
  }, []);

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

  const persistAndFlush = (next: LessonProgress) => {
    persist(next);
    void saveProgress(next);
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

  if (!concept || !drill) return null;
  if (!ready) return <p className="px-4 py-6 text-sm text-muted-foreground">Opening the lesson…</p>;

  if (reference) {
    return (
      <ConceptHandbook
        concept={concept}
        builtInTutorOnly
        onBack={() => onCloseReference?.()}
        backLabel="Back to the lesson"
        onOpen={onOpen}
        extraActions={<Button variant="ghost" onClick={onBack}>Concept library</Button>}
      />
    );
  }

  const predictPick = progress.predictPick ?? null;
  const revealed = Math.max(progress.revealedWatchSteps ?? 0, step === "watch" || progress.furthestStep >= stepIndex("watch") ? 1 : 0);
  const triedFixes = progress.triedFixes ?? [];
  const applyPicks = progress.applyPicks ?? [];
  const watchDone = revealed >= drill.watch.steps.length;
  const workingTried = triedFixes.some((index) => drill.fix.choices[index]?.works);
  const applyRight = drill.apply.options.some((option, index) => option.correct && applyPicks.includes(index));
  const heading = headingFor(drill, conceptId, step, watchDone);
  const tutorScreen: DrillTutorScreen = {
    concept,
    drill,
    step,
    predictPick,
    revealedWatchSteps: revealed,
    triedFixes,
    ideasChecked: progress.ideasChecked,
    tickedIdeas: progress.tickedIdeas,
    explanationLength: progress.explanation.trim().length,
    applyPicks,
  };

  const goTo = (next: LessonStep) => {
    const index = stepIndex(next);
    if (index > progress.furthestStep) return;
    flushExplanation();
    persist(visitStep(progressRef.current, index));
    setStep(next);
    requestEpoch.current += 1;
    setTutorThinking(false);
  };

  const advance = (next: LessonStep) => {
    flushExplanation();
    let current = reachStep(progressRef.current, stepIndex(next));
    if (next === "watch" && (current.revealedWatchSteps ?? 0) < 1) {
      current = { ...current, revealedWatchSteps: 1 };
    }
    persist(current);
    setStep(next);
    requestEpoch.current += 1;
    setTutorThinking(false);
  };

  const askTutor = (raw: string) => {
    const question = raw.trim();
    if (!question || interviewClosed || tutorThinking) return;
    const builtIn = answerDrillTutor(question, tutorScreen);
    if (builtIn) {
      pushTurn(drillTutorQuestions(tutorScreen).find((item) => item.text.toLowerCase() === question.toLowerCase())?.text ?? question, builtIn);
      setTutorDraft("");
      return;
    }
    if (!(modelAvailable && modelOptIn)) {
      pushTurn(question, OFFLINE_MISS);
      setTutorDraft("");
      return;
    }
    const epoch = requestEpoch.current + 1;
    requestEpoch.current = epoch;
    const requestConceptId = concept.id;
    setTutorThinking(true);
    const visible = visibleDrillText(tutorScreen);
    void requestLessonReply({
      message: question,
      history: tutorTurns.flatMap((turn) => [
        { role: "user" as const, text: turn.question },
        { role: "assistant" as const, text: turn.answer },
      ]),
      context: {
        kind: "lesson",
        step,
        facts: { visible: visible.join("\n") },
        concept: drillModelConcept(concept.title),
        interviewLocked: false,
        watchDone,
        pickedRight: applyRight,
      },
    }).then((reply) => {
      if (!handbookCallbackIsCurrent({
        requestId: epoch,
        activeRequestId: requestEpoch.current,
        requestConceptId,
        currentConceptId: concept.id,
      })) return;
      const latest = useLabStore.getState();
      if (latest.interviewLocked && !latest.reviewUnlocked) {
        setTutorThinking(false);
        setTutorOpen(false);
        return;
      }
      pushTurn(question, reply ? lessonModelReply(reply.replace(/<[^>]+>/g, ""), { visible: visible.join("\n") }, drillModelConcept(concept.title)) : MODEL_MISS);
      setTutorDraft("");
      setTutorThinking(false);
    }).catch(() => {
      if (!handbookCallbackIsCurrent({
        requestId: epoch,
        activeRequestId: requestEpoch.current,
        requestConceptId,
        currentConceptId: concept.id,
      })) return;
      pushTurn(question, MODEL_MISS);
      setTutorThinking(false);
    });
  };

  const pushTurn = (question: string, answer: string) => {
    tutorSeq.current += 1;
    setTutorTurns((current) => [...current, {
      id: `drill-tutor-${tutorSeq.current}`,
      question,
      stamp: drillTutorStamp(tutorScreen),
      answer,
      settingsKey: drillTutorStamp(tutorScreen),
    }]);
  };

  return (
    <>
      <p className="sr-only" aria-live="polite">{liveMessage}</p>
      <LessonShell
        trackLabel={TRACK_LABEL[concept.track]}
        title={concept.title}
        step={step}
        furthestStep={progress.furthestStep}
        heading={heading}
        onStep={goTo}
        onReference={() => {
          requestEpoch.current += 1;
          onReference?.();
        }}
        onBack={onBack}
        tutorOpen={tutorOpen && !interviewClosed}
        onTutorToggle={interviewClosed ? undefined : () => {
          setTutorOpen((open) => {
            if (open) {
              requestEpoch.current += 1;
              setTutorThinking(false);
            }
            return !open;
          });
        }}
        tutorButtonRef={tutorButtonRef}
        tutor={interviewClosed ? undefined : (
          <LessonTutorPanel
            onScreen={describeDrillScreen(tutorScreen)}
            settingsKey={drillTutorStamp(tutorScreen)}
            turns={tutorTurns}
            suggestions={drillTutorQuestions(tutorScreen)}
            draft={tutorDraft}
            thinking={tutorThinking}
            showButtons={false}
            modelAvailable={modelAvailable}
            modelOptIn={modelOptIn}
            onDraft={setTutorDraft}
            onAsk={() => askTutor(tutorDraft)}
            onSuggest={(text) => askTutor(text)}
            onModelOptIn={setModelOptIn}
          />
        )}
        instructions={(
          <Instructions
            drill={drill}
            step={step}
            predictPick={predictPick}
            watchDone={watchDone}
            workingTried={workingTried}
            checked={progress.ideasChecked}
            applyRight={applyRight}
            onWatch={() => advance("watch")}
            onFix={() => advance("fix")}
            onExplain={() => advance("explain")}
            onApply={() => advance("apply")}
            onNext={() => {
              const index = CONCEPTS.findIndex((item) => item.id === conceptId);
              const next = CONCEPTS[index + 1];
              if (next) onOpen(next.id);
              else onBack();
            }}
          />
        )}
        lab={(
          <Panel
            drill={drill}
            step={step}
            progress={progress}
            predictPick={predictPick}
            revealed={revealed}
            triedFixes={triedFixes}
            applyPicks={applyPicks}
            onPredict={(index) => {
              persistAndFlush({ ...progressRef.current, predictPick: index });
              setLiveMessage(drill.predict.options[index]?.reply ?? "");
            }}
            onReveal={() => {
              const next = Math.min(drill.watch.steps.length, revealed + 1);
              persistAndFlush({ ...progressRef.current, revealedWatchSteps: next });
              setLiveMessage(drill.watch.steps[next - 1] ?? "");
            }}
            onFix={(index) => {
              const next = triedFixes.includes(index) ? triedFixes : [...triedFixes, index];
              persistAndFlush({ ...progressRef.current, triedFixes: next });
              const choice = drill.fix.choices[index];
              setLiveMessage(choice ? `${choice.works ? "Works." : "Doesn't work."} ${choice.happens}` : "");
            }}
            onExplanation={persistExplanation}
            onCheck={() => {
              persist({ ...progressRef.current, ideasChecked: true });
              setCheckedExplanation(progressRef.current.explanation);
              explainGrade.start({
                conceptId,
                answer: progressRef.current.explanation,
                ideas: drill.explain.ideas.map((idea) => ({ id: idea.id, text: idea.text })),
                interviewLocked: interviewClosed,
              });
            }}
            gradeView={explainGrade.view}
            gradingAvailable={gradingAvailable}
            modelOptIn={modelOptIn}
            onModelOptIn={setModelOptIn}
            checkedExplanation={checkedExplanation}
            onTick={(id, on) => persist({
              ...progressRef.current,
              tickedIdeas: on ? [...new Set([...progressRef.current.tickedIdeas, id])] : progressRef.current.tickedIdeas.filter((item) => item !== id),
            })}
            onApply={(index) => {
              const next = applyPicks.includes(index) ? applyPicks : [...applyPicks, index];
              let saved: LessonProgress = { ...progressRef.current, applyPicks: next };
              if (drill.apply.options[index]?.correct) saved = finishLesson(saved, new Date());
              persistAndFlush(saved);
              setLiveMessage(drill.apply.options[index]?.reply ?? "");
            }}
          />
        )}
      />
    </>
  );
}

function headingFor(drill: ConceptDrill, conceptId: string, step: LessonStep, watchDone: boolean): string {
  if (step === "predict") return questionFor(conceptId) ?? drill.predict.ask;
  if (step === "watch") return watchDone ? "So that's the problem." : "What do you think happens next?";
  if (step === "fix") return drill.fix.goal;
  if (step === "explain") return drill.explain.heading;
  return "Same idea, different place.";
}

function Instructions(props: {
  drill: ConceptDrill;
  step: LessonStep;
  predictPick: number | null;
  watchDone: boolean;
  workingTried: boolean;
  checked: boolean;
  applyRight: boolean;
  onWatch: () => void;
  onFix: () => void;
  onExplain: () => void;
  onApply: () => void;
  onNext: () => void;
}) {
  if (props.step === "predict") {
    return (
      <>
        <p className="text-[15px] leading-relaxed text-muted-foreground">{props.drill.predict.setup}</p>
        {props.predictPick !== null && (
          <>
            <p className="text-[15px] leading-relaxed text-muted-foreground">Now see how it plays out.</p>
            <Button className="h-11 self-start px-5" onClick={props.onWatch}>See what happens</Button>
          </>
        )}
      </>
    );
  }
  if (props.step === "watch") {
    if (!props.watchDone) {
      return (
        <>
          <p className="text-[15px] leading-relaxed text-muted-foreground">{props.drill.predict.setup}</p>
          <p className="text-[15px] leading-relaxed text-muted-foreground">Say it in your head before you look.</p>
        </>
      );
    }
    return (
      <>
        <p className="text-[15px] leading-relaxed text-muted-foreground">{props.drill.watch.why}</p>
        <Button className="h-11 self-start px-5" onClick={props.onFix}>Try to fix it</Button>
      </>
    );
  }
  if (props.step === "fix") {
    return (
      <>
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          Try any of them and see what happens. At least one works, and it costs you something.
        </p>
        {props.workingTried && <Button className="h-11 self-start px-5" onClick={props.onExplain}>Explain it</Button>}
      </>
    );
  }
  if (props.step === "explain") {
    return (
      <>
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          Your own words are the part that sticks, so there’s nothing to copy from here.
        </p>
        {props.checked && (
          <>
            <p className="text-[15px] leading-relaxed text-muted-foreground">Anything you leave unticked comes back first.</p>
            <Button className="h-11 self-start px-5" onClick={props.onApply}>Try it somewhere new</Button>
          </>
        )}
      </>
    );
  }
  return (
    <>
      <p className="text-[15px] leading-relaxed text-muted-foreground">{props.drill.apply.setup}</p>
      {props.applyRight && (
        <>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            That’s the lesson. It comes back tomorrow with one quick question.
          </p>
          <Button className="h-11 self-start px-5" onClick={props.onNext}>Next concept</Button>
        </>
      )}
    </>
  );
}

function Panel(props: {
  drill: ConceptDrill;
  step: LessonStep;
  progress: LessonProgress;
  predictPick: number | null;
  revealed: number;
  triedFixes: number[];
  applyPicks: number[];
  onPredict: (index: number) => void;
  onReveal: () => void;
  onFix: (index: number) => void;
  onExplanation: (value: string) => void;
  onCheck: () => void;
  onTick: (id: string, on: boolean) => void;
  onApply: (index: number) => void;
  gradeView: ExplainGradeView;
  gradingAvailable: boolean;
  modelOptIn: boolean;
  onModelOptIn: (value: boolean) => void;
  checkedExplanation: string;
}) {
  if (props.step === "predict") {
    return (
      <section className="flex min-w-0 flex-[2.1] flex-col gap-3 rounded-lg border border-border p-4">
        <p className="font-medium">{props.drill.predict.ask}</p>
        {props.drill.predict.options.map((option, index) => {
          const open = props.predictPick === index;
          return (
            <button
              key={option.text}
              type="button"
              aria-pressed={open}
              className={`rounded-lg border px-4 py-3 text-left ${open ? "border-foreground" : "border-border"}`}
              onClick={() => props.onPredict(index)}
            >
              <span className="block">{option.text}</span>
              {open && <span className={`mt-2 block text-sm leading-6 ${resultTone(option.correct)}`}>{option.reply}</span>}
            </button>
          );
        })}
      </section>
    );
  }

  if (props.step === "watch") {
    const shown = props.drill.watch.steps.slice(0, props.revealed);
    const done = props.revealed >= props.drill.watch.steps.length;
    return (
      <section className="flex min-w-0 flex-[2.1] flex-col gap-4 rounded-lg border border-border p-4">
        <ol className="space-y-3">
          {shown.map((line, index) => (
            <li key={line} className="flex gap-3 text-sm leading-6">
              <span className={`mt-2 size-2 shrink-0 rounded-full ${done && index === shown.length - 1 ? "bg-load" : "bg-muted-foreground"}`} />
              <span>{line}</span>
            </li>
          ))}
        </ol>
        {!done && (
          <div className="flex flex-wrap items-center gap-3">
            <Button className="h-11 px-5" onClick={props.onReveal}>Show what happens next</Button>
            <span className="text-sm text-muted-foreground">{props.revealed} of {props.drill.watch.steps.length}</span>
          </div>
        )}
      </section>
    );
  }

  if (props.step === "fix") {
    return (
      <section className="flex min-w-0 flex-[2.1] flex-col gap-3 rounded-lg border border-border p-4">
        <p className="font-medium">What would you try?</p>
        {props.drill.fix.choices.map((choice, index) => {
          const open = props.triedFixes.includes(index);
          return (
            <div key={choice.text}>
              <button
                type="button"
                aria-pressed={open}
                className={`w-full rounded-lg border px-4 py-3 text-left ${open ? "border-foreground" : "border-border"}`}
                onClick={() => props.onFix(index)}
              >
                {choice.text}
              </button>
              {open && (
                <div className="mt-2 space-y-2 px-1 text-sm leading-6">
                  <p><span className={`font-medium ${resultTone(choice.works)}`}>{choice.works ? "Works." : "Doesn't work."}</span> {choice.happens}</p>
                  {choice.cost && <p><span className="font-medium">What it costs:</span> {choice.cost}</p>}
                </div>
              )}
            </div>
          );
        })}
      </section>
    );
  }

  if (props.step === "explain") {
    const longEnough = props.progress.explanation.trim().length >= EXPLAIN_MIN;
    return (
      <section className="flex min-w-0 flex-[2.1] flex-col gap-4 rounded-lg border border-border p-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <label className="text-sm font-medium" htmlFor="lesson-explanation">Your answer</label>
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
        {!props.progress.ideasChecked && (
          <Button className="h-11 self-start px-5" variant="secondary" disabled={!longEnough} onClick={props.onCheck}>
            Check my answer
          </Button>
        )}
        {props.progress.ideasChecked && props.progress.explanation !== props.checkedExplanation && (
          <Button className="h-11 self-start px-5" variant="secondary" disabled={!longEnough} onClick={props.onCheck}>
            Check again
          </Button>
        )}
        {props.progress.ideasChecked && (
          <>
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">Did you say these?</legend>
              {props.drill.explain.ideas.map((idea) => (
                <label key={idea.id} className="flex items-start gap-3 text-sm leading-6">
                  <Checkbox
                    checked={props.progress.tickedIdeas.includes(idea.id)}
                    onCheckedChange={(value) => props.onTick(idea.id, value === true)}
                  />
                  <span>{idea.text}</span>
                </label>
              ))}
            </fieldset>
            <ExplainGradePanel view={props.gradeView} ideas={props.drill.explain.ideas} />
          </>
        )}
      </section>
    );
  }

  return (
    <section className="flex min-w-0 flex-[2.1] flex-col gap-3 rounded-lg border border-border p-4">
      <p className="font-medium">{props.drill.apply.question}</p>
      {props.drill.apply.options.map((option, index) => {
        const open = props.applyPicks.includes(index);
        return (
          <button
            key={option.text}
            type="button"
            aria-pressed={open}
            className={`rounded-lg border px-4 py-3 text-left ${open ? "border-foreground" : "border-border"}`}
            onClick={() => props.onApply(index)}
          >
            <span className="block font-medium">{option.text}</span>
            {open && <span className={`mt-2 block text-sm leading-6 ${resultTone(option.correct)}`}>{option.reply}</span>}
          </button>
        );
      })}
    </section>
  );
}
