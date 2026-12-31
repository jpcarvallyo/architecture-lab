import { describe, expect, it } from "vitest";
import { BACKPRESSURE } from "../../learning/backpressure-lesson";
import { endingReviewSentence, watchDoneCopy } from "./lesson-copy";

const IDEA_IDS = BACKPRESSURE.ideas.map((idea) => idea.id);

describe("lesson ending and Watch copy", () => {
  it("leaves out the review-start sentence when every idea is ticked", () => {
    expect(endingReviewSentence(IDEA_IDS)).toBeNull();
  });

  it("keeps the size-the-limit sentence when that idea is the first one left unticked", () => {
    expect(endingReviewSentence(["piles-up", "bigger-is-longer"])).toBe(
      "It will start with how to size the limit, which you left out.",
    );
  });

  it("says an unticked idea comes first when the first gap is not the limit idea", () => {
    expect(endingReviewSentence(["piles-up"])).toBe("It will start with an idea you left unticked.");
    expect(endingReviewSentence([])).toBe("It will start with an idea you left unticked.");
  });

  it("does not claim a 0 s guess when Watch opens with no guess", () => {
    const copy = watchDoneCopy(null);
    expect(copy.heading).toBe("The wait passes two minutes.");
    expect(copy.guessSentence).toBeNull();
  });

  it("still compares a saved guess after Watch finishes", () => {
    const low = watchDoneCopy(Array.from({ length: 61 }, () => 40));
    expect(low.heading).toBe(BACKPRESSURE.watch.guessedLow);
    expect(low.guessSentence).toContain("You guessed 40 s.");

    const close = watchDoneCopy(Array.from({ length: 61 }, () => 120));
    expect(close.heading).toBe(BACKPRESSURE.watch.guessedClose);
  });
});
