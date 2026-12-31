import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { LESSON_STEPS, type LessonStep } from "../../learning/progress";
import { TutorDock } from "./TutorDock";
import { useMinWidth } from "./useMinWidth";

const STEP_LABEL: Record<LessonStep, string> = {
  predict: "Predict",
  watch: "Watch",
  fix: "Fix",
  explain: "Explain",
  apply: "Apply",
};

export function LessonShell({
  trackLabel,
  title,
  step,
  furthestStep,
  heading,
  onStep,
  onReference,
  onBack,
  instructions,
  lab,
  tutorOpen = false,
  onTutorToggle,
  tutorButtonRef,
  tutor,
}: {
  trackLabel: string;
  title: string;
  step: LessonStep;
  furthestStep: number;
  heading: string;
  onStep: (step: LessonStep) => void;
  onReference: () => void;
  onBack: () => void;
  instructions: ReactNode;
  lab: ReactNode;
  tutorOpen?: boolean;
  onTutorToggle?: () => void;
  tutorButtonRef?: RefObject<HTMLButtonElement | null>;
  tutor?: ReactNode;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const tutorWasOpen = useRef(false);
  const desktop = useMinWidth(1280);
  const showTutor = Boolean(tutor && tutorOpen && onTutorToggle);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step, heading]);

  useEffect(() => {
    if (tutorWasOpen.current && !tutorOpen) tutorButtonRef?.current?.focus();
    tutorWasOpen.current = tutorOpen;
  }, [tutorButtonRef, tutorOpen]);

  useEffect(() => {
    if (!showTutor || !onTutorToggle) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onTutorToggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onTutorToggle, showTutor]);

  return (
    <main className={`mx-auto flex flex-col gap-7 px-4 py-7 sm:px-[clamp(16px,3vw,40px)] ${showTutor && desktop ? "max-w-[1720px]" : "max-w-[1360px]"}`}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <button type="button" className="w-fit py-1 text-left text-muted-foreground" onClick={onBack}>
            Concepts, {trackLabel.toLowerCase()}
          </button>
          <h1 className="text-[34px] leading-[1.15] font-semibold tracking-tight">{title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <ol aria-label="Lesson steps" className="flex list-none flex-wrap gap-0.5 p-0">
            {LESSON_STEPS.map((item, index) => {
              const reached = index <= furthestStep;
              const current = item === step;
              return (
                <li key={item}>
                  <button
                    type="button"
                    disabled={!reached}
                    aria-current={current ? "step" : undefined}
                    className={`min-h-11 px-3 text-sm ${current ? "font-semibold shadow-[inset_0_-2px_0_var(--foreground)]" : reached ? "text-muted-foreground" : "text-ink-3"}`}
                    onClick={() => reached && onStep(item)}
                  >
                    {STEP_LABEL[item]}
                  </button>
                </li>
              );
            })}
          </ol>
          <Button variant="outline" data-testid="lesson-reference" onClick={onReference}>Reference</Button>
          {onTutorToggle && (
            <Button
              ref={tutorButtonRef}
              variant="outline"
              data-testid="lesson-tutor-toggle"
              aria-expanded={tutorOpen}
              onClick={onTutorToggle}
            >
              {tutorOpen ? "Close tutor" : "Ask the tutor"}
            </Button>
          )}
        </div>
      </div>
      <div className={`flex flex-col gap-7 min-[640px]:flex-row min-[640px]:items-start min-[640px]:gap-14 ${showTutor && desktop ? "min-[1280px]:gap-8" : ""}`}>
        <section className="flex min-w-0 flex-1 flex-col gap-4 min-[640px]:max-w-[340px] min-[640px]:basis-[340px]">
          <h2 ref={headingRef} tabIndex={-1} data-testid="lesson-step-heading" className="text-[22px] leading-tight font-semibold tracking-tight outline-none">
            {heading}
          </h2>
          {instructions}
        </section>
        {lab}
        {showTutor && desktop && tutor && (
          <TutorDock>{tutor}</TutorDock>
        )}
      </div>
      {showTutor && !desktop && tutor && (
        <TutorDock>{tutor}</TutorDock>
      )}
    </main>
  );
}
