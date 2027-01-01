import { describe, expect, it } from "vitest";
import { emptyProgress, finishLesson } from "./progress";
import { dueConcepts, libraryStatus, pickReviewIdea } from "./library";

describe("concept library", () => {
  const today = new Date(2027, 0, 1);

  it("uses New, In progress, Due today, and a later return date", () => {
    expect(libraryStatus(undefined, today)).toBe("New");
    expect(libraryStatus({ ...emptyProgress("idempotency"), furthestStep: 1 }, today)).toBe("In progress");
    const finished = finishLesson(emptyProgress("idempotency"), today);
    expect(libraryStatus(finished, today)).toBe("Back on Jan 2");
    expect(libraryStatus(finished, new Date(2027, 0, 2))).toBe("Due today");
    expect(libraryStatus({ ...finished, review: { step: 0, dueOn: "2026-12-31" } }, today)).toBe("Due today");
  });

  it("asks an unticked idea before a ticked one", () => {
    const progress = {
      ...finishLesson(emptyProgress("idempotency"), today),
      tickedIdeas: ["no-answer", "same-key"],
      ideaAskedAt: {},
    };
    expect(pickReviewIdea(progress)?.id).toBe("save-first");
  });

  it("lists overdue concepts as due", () => {
    const finished = finishLesson(emptyProgress("caching"), new Date(2026, 11, 30));
    expect(dueConcepts({ caching: finished }, today)).toEqual(["caching"]);
  });
});
