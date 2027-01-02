import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ideasFor, pickReviewIdea, reviewHeading, type ReviewIdea } from "../learning/library";
import { loadProgress, saveProgress } from "../learning/learning-db";
import type { LessonProgress } from "../learning/progress";
import { INTERVALS, nextReview } from "../learning/review-schedule";

export function ConceptReview({
  dueIds,
  onChanged,
}: {
  dueIds: string[];
  onChanged: () => void;
}) {
  const conceptId = dueIds[0];
  const [progress, setProgress] = useState<LessonProgress | null>(null);
  const [idea, setIdea] = useState<ReviewIdea | null>(null);
  const [answer, setAnswer] = useState("");
  const [shown, setShown] = useState(false);
  const askedSave = useRef(Promise.resolve());

  useEffect(() => {
    if (!conceptId) return;
    let cancelled = false;
    void loadProgress(conceptId).then((saved) => {
      if (cancelled) return;
      const nextIdea = pickReviewIdea(saved) ?? ideasFor(conceptId)[0] ?? null;
      const opened = nextIdea
        ? { ...saved, ideaAskedAt: { ...saved.ideaAskedAt, [nextIdea.id]: new Date().toISOString() } }
        : saved;
      setProgress(opened);
      setIdea(nextIdea);
      setAnswer("");
      setShown(false);
      if (nextIdea) askedSave.current = saveProgress(opened);
    });
    return () => {
      cancelled = true;
    };
  }, [conceptId]);

  if (!conceptId) return null;
  if (!progress || !idea || progress.conceptId !== conceptId) {
    return <p className="text-sm text-muted-foreground">Opening today’s review…</p>;
  }

  const grade = async (remembered: boolean) => {
    if (!progress.review) return;
    await askedSave.current;
    const latest = await loadProgress(progress.conceptId);
    const review = latest.review ?? progress.review;
    const missed = remembered
      ? (latest.missedIdeas ?? []).filter((id) => id !== idea.id)
      : [...new Set([...(latest.missedIdeas ?? []), idea.id])];
    await saveProgress({
      ...latest,
      missedIdeas: missed,
      review: nextReview(review, remembered, new Date()),
    });
    setProgress(null);
    setIdea(null);
    onChanged();
  };

  return (
    <section className="flex flex-col gap-8 border-b border-border pb-9 min-[800px]:flex-row min-[800px]:items-start min-[800px]:gap-14" data-testid="concept-review">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h1 className="text-[34px] leading-[1.15] font-semibold tracking-tight">{reviewHeading(dueIds.length)}</h1>
        <p className="text-[15px] leading-relaxed text-muted-foreground">
          Answer from memory before you look. It takes about three minutes, and the ones you miss come back sooner.
        </p>
      </div>
      <div className="flex min-w-0 flex-[1.3] flex-col gap-3">
        <label className="text-[17px] leading-snug font-semibold" htmlFor="concept-review-answer">{idea.question}</label>
        <Textarea
          id="concept-review-answer"
          data-testid="concept-review-answer"
          className="min-h-24"
          value={answer}
          onChange={(event) => setAnswer(event.target.value)}
        />
        {!shown && (
          <Button className="h-11 self-start px-5" disabled={!answer.trim()} onClick={() => setShown(true)}>
            Show the answer
          </Button>
        )}
        {shown && (
          <>
            <p className="text-[15px] leading-relaxed" data-testid="concept-review-key">{idea.answer}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => void grade(true)}>I had it</Button>
              <Button variant="outline" onClick={() => void grade(false)}>Not quite</Button>
              <span className="text-sm text-muted-foreground">{gapLabel(progress.review?.step ?? 0)}</span>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function gapLabel(step: number): string {
  const days = INTERVALS[Math.min(step + 1, INTERVALS.length - 1)] ?? 1;
  return days === 1 ? "Back tomorrow." : `Back in ${days} days.`;
}
