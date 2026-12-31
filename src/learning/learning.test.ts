import { describe, expect, it } from "vitest";
import { CONCEPTS } from "../concepts/library";
import { getScenario } from "../scenarios/catalog";
import { BACKPRESSURE } from "./backpressure-lesson";
import { CONCEPT_QUESTIONS } from "./concept-questions";
import { START, explainRun, formatWait, runQueue, solutionFor } from "./queue-model";
import { firstReview, isDue, nextReview } from "./review-schedule";

describe("backpressure queue model", () => {
  it("lets the wait climb past two minutes with no limit", () => {
    const run = runQueue(START);
    expect(run.waits).toHaveLength(61);
    expect(run.waiting[60]).toBe(16800);
    expect(formatWait(run.longestWait)).toBe("2 min 20 s");
  });

  it("makes the limit set the wait", () => {
    expect(runQueue({ ...START, limit: 240 }).longestWait).toBe(2);
    expect(runQueue({ ...START, limit: 960 }).longestWait).toBe(8);
    expect(runQueue({ ...START, limit: 240 }).refused[60]).toBe(280);
  });

  it("recognizes both fixes and nothing else", () => {
    expect(solutionFor(START)).toBeNull();
    expect(solutionFor({ ...START, limit: 240 })).toBe("limit");
    expect(solutionFor({ ...START, workers: 10 })).toBe("workers");
    expect(solutionFor({ ...START, limit: 480 })).toBeNull();
    expect(solutionFor({ ...START, limit: 240, traffic: "burst" })).toBeNull();
  });

  it("drains a burst but multiplies refused retries", () => {
    const burst = runQueue({ ...START, traffic: "burst" });
    expect(burst.waiting[60]).toBe(0);
    expect(formatWait(burst.longestWait)).toBe("23 s");
    expect(Math.round(runQueue({ ...START, limit: 960, retry: true }).attempts[60])).toBe(1407);
  });

  it("explains the current settings", () => {
    expect(explainRun({ ...START, limit: 240 })).toContain("240 waiting ÷ 120 finished per second = 2 s");
    expect(explainRun({ ...START, workers: 1, traffic: "burst" })).toContain("can’t drain");
  });
});

describe("review schedule", () => {
  const today = new Date(2026, 11, 31);
  it("widens after a right answer and resets after a miss", () => {
    const first = firstReview(today);
    expect(first.dueOn).toBe("2027-01-01");
    expect(isDue(first, today)).toBe(false);
    const second = nextReview(first, true, new Date(2027, 0, 1));
    expect(second).toEqual({ step: 1, dueOn: "2027-01-05" });
    expect(nextReview(second, false, new Date(2027, 0, 5))).toEqual({ step: 0, dueOn: "2027-01-06" });
  });
});

describe("lesson content", () => {
  it("has one question per concept and points at real records", () => {
    expect(CONCEPT_QUESTIONS.map((item) => item.id)).toEqual(CONCEPTS.map((item) => item.id));
    expect(new Set(CONCEPT_QUESTIONS.map((item) => item.id)).size).toBe(CONCEPTS.length);
    expect(CONCEPTS.find((item) => item.id === "durable-execution")?.track).toBe("agentic");
    expect(getScenario(BACKPRESSURE.scenarioId)).toBeTruthy();
    expect(BACKPRESSURE.apply.options.filter((option) => option.correct)).toHaveLength(1);
  });
});
