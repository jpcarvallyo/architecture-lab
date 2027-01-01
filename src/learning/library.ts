import { CONCEPTS } from "../concepts/library";
import { BACKPRESSURE } from "./backpressure-lesson";
import { drillFor } from "./concept-drills";
import { emptyProgress, type LessonProgress } from "./progress";
import { isDue } from "./review-schedule";

export interface ReviewIdea {
  id: string;
  question: string;
  answer: string;
}

export function ideasFor(conceptId: string): ReviewIdea[] {
  if (conceptId === BACKPRESSURE.conceptId) {
    return BACKPRESSURE.ideas.map((idea) => ({ id: idea.id, question: idea.review.question, answer: idea.review.answer }));
  }
  return (drillFor(conceptId)?.explain.ideas ?? []).map((idea) => ({
    id: idea.id,
    question: idea.review.question,
    answer: idea.review.answer,
  }));
}

export function libraryStatus(progress: LessonProgress | undefined, today: Date): string {
  const saved = progress ?? emptyProgress("unknown");
  if (saved.review) {
    if (isDue(saved.review, today)) return "Due today";
    return `Back on ${formatDue(saved.review.dueOn)}`;
  }
  if (started(saved)) return "In progress";
  return "New";
}

export function dueConcepts(progressById: Record<string, LessonProgress>, today: Date): string[] {
  return CONCEPTS.map((concept) => concept.id).filter((id) => {
    const review = progressById[id]?.review;
    return Boolean(review && isDue(review, today));
  });
}

export function pickReviewIdea(progress: LessonProgress): ReviewIdea | undefined {
  const ideas = ideasFor(progress.conceptId);
  if (ideas.length === 0) return undefined;
  const missed = new Set(progress.missedIdeas ?? []);
  const priority = ideas.filter((idea) => !progress.tickedIdeas.includes(idea.id) || missed.has(idea.id));
  const pool = priority.length > 0 ? priority : ideas;
  return [...pool].sort((left, right) => askedAt(progress, left.id).localeCompare(askedAt(progress, right.id)))[0];
}

export function reviewHeading(count: number): string {
  if (count === 1) return "One to bring back today";
  if (count === 2) return "Two to bring back today";
  return `${count} to bring back today`;
}

function started(progress: LessonProgress): boolean {
  return progress.furthestStep > 0
    || progress.currentStep > 0
    || Boolean(progress.explanation)
    || progress.predictPick != null
    || (progress.triedFixes?.length ?? 0) > 0
    || (progress.applyPicks?.length ?? 0) > 0
    || (progress.revealedWatchSteps ?? 0) > 0
    || progress.guess !== null;
}

function askedAt(progress: LessonProgress, ideaId: string): string {
  return progress.ideaAskedAt[ideaId] ?? "";
}

function formatDue(dueOn: string): string {
  const [year, month, day] = dueOn.split("-").map(Number);
  const date = new Date(year ?? 2027, (month ?? 1) - 1, day ?? 1);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
