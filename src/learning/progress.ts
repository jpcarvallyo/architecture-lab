import { firstReview, type ReviewState } from "./review-schedule";

export const LESSON_STEPS = ["predict", "watch", "fix", "explain", "apply"] as const;
export type LessonStep = (typeof LESSON_STEPS)[number];

export interface LessonProgress {
  conceptId: string;
  currentStep: number;
  furthestStep: number;
  guess: number[] | null;
  fixesFound: { limit: boolean; workers: boolean };
  explanation: string;
  ideasChecked: boolean;
  tickedIdeas: string[];
  review: ReviewState | null;
  ideaAskedAt: Record<string, string>;
  /** Concept-drill lessons. Optional so saved backpressure progress still loads. */
  predictPick?: number | null;
  revealedWatchSteps?: number;
  triedFixes?: number[];
  applyPicks?: number[];
  missedIdeas?: string[];
}

export function emptyProgress(conceptId: string): LessonProgress {
  return {
    conceptId,
    currentStep: 0,
    furthestStep: 0,
    guess: null,
    fixesFound: { limit: false, workers: false },
    explanation: "",
    ideasChecked: false,
    tickedIdeas: [],
    review: null,
    ideaAskedAt: {},
    predictPick: null,
    revealedWatchSteps: 0,
    triedFixes: [],
    applyPicks: [],
    missedIdeas: [],
  };
}

export function recordGuess(progress: LessonProgress, guess: number[]): LessonProgress {
  return { ...progress, guess };
}

export function reachStep(progress: LessonProgress, step: number): LessonProgress {
  return {
    ...progress,
    currentStep: step,
    furthestStep: Math.max(progress.furthestStep, step),
  };
}

export function visitStep(progress: LessonProgress, step: number): LessonProgress {
  return { ...progress, currentStep: step };
}

/** Reopening a finished lesson clears the chart and drill picks, hides the ideas until Check, and keeps the saved explanation, ticks, and review. */
export function openLesson(progress: LessonProgress): LessonProgress {
  if (!progress.review) return progress;
  return {
    ...progress,
    currentStep: 0,
    guess: null,
    predictPick: null,
    revealedWatchSteps: 0,
    triedFixes: [],
    applyPicks: [],
    ideasChecked: false,
  };
}

/** Finishing creates the first review only when the concept does not already have one. */
export function finishLesson(progress: LessonProgress, today: Date): LessonProgress {
  return {
    ...progress,
    currentStep: LESSON_STEPS.length - 1,
    furthestStep: Math.max(progress.furthestStep, LESSON_STEPS.length - 1),
    review: progress.review ?? firstReview(today),
  };
}

export function stepIndex(step: LessonStep): number {
  return LESSON_STEPS.indexOf(step);
}

export function stepAt(index: number): LessonStep {
  return LESSON_STEPS[index] ?? "predict";
}
