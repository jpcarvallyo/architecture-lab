import { describe, expect, it } from "vitest";
import { emptyProgress, finishLesson, openLesson, recordGuess } from "./progress";

describe("lesson progress", () => {
  const today = new Date(2026, 11, 31);

  it("creates the first review only when none exists", () => {
    const started = emptyProgress("backpressure");
    const finished = finishLesson(started, today);
    expect(finished.review).toEqual({ step: 0, dueOn: "2027-01-01" });
    const again = finishLesson({ ...finished, review: { step: 2, dueOn: "2027-01-20" } }, new Date(2027, 0, 2));
    expect(again.review).toEqual({ step: 2, dueOn: "2027-01-20" });
  });

  it("starts a replay with an empty chart and keeps the saved explanation", () => {
    const finished = finishLesson(
      recordGuess(emptyProgress("backpressure"), Array.from({ length: 61 }, () => 12)),
      today,
    );
    const withText = { ...finished, explanation: "A bigger queue only makes the wait longer." };
    const replay = openLesson(withText);
    expect(replay.guess).toBeNull();
    expect(replay.explanation).toBe("A bigger queue only makes the wait longer.");
    expect(replay.review).toEqual(finished.review);
    expect(replay.furthestStep).toBe(finished.furthestStep);
  });

  it("clears drill picks on replay and keeps the explanation", () => {
    const finished = finishLesson({
      ...emptyProgress("idempotency"),
      predictPick: 2,
      revealedWatchSteps: 5,
      triedFixes: [0, 1],
      applyPicks: [0],
      explanation: "A timeout means we do not know.",
      ideasChecked: true,
      tickedIdeas: ["no-answer"],
    }, today);
    const replay = openLesson(finished);
    expect(replay.predictPick).toBeNull();
    expect(replay.revealedWatchSteps).toBe(0);
    expect(replay.triedFixes).toEqual([]);
    expect(replay.applyPicks).toEqual([]);
    expect(replay.explanation).toBe("A timeout means we do not know.");
    expect(replay.review).toEqual(finished.review);
    expect(replay.ideasChecked).toBe(false);
    expect(replay.tickedIdeas).toEqual(finished.tickedIdeas);
  });

  it("keeps checked ideas when an unfinished lesson is reopened", () => {
    const checked = {
      ...emptyProgress("idempotency"),
      explanation: "A timeout means we do not know.",
      ideasChecked: true,
      tickedIdeas: ["no-answer"],
    };
    expect(openLesson(checked).ideasChecked).toBe(true);
    expect(openLesson(checked).tickedIdeas).toEqual(["no-answer"]);
  });

  it("keeps an unfinished guess when the lesson is reopened", () => {
    const guess = Array.from({ length: 61 }, () => 8);
    const open = openLesson(recordGuess(emptyProgress("backpressure"), guess));
    expect(open.guess).toEqual(guess);
  });
});
