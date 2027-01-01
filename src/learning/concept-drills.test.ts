import { describe, expect, it } from "vitest";
import { CONCEPTS } from "../concepts/library";
import { CONCEPT_DRILLS, drillFor, type DrillOption } from "./concept-drills";
import { BACKPRESSURE } from "./backpressure-lesson";
import { questionFor } from "./concept-questions";

describe("concept drills", () => {
  it("covers every concept except the one with its own lab", () => {
    const expected = CONCEPTS.map((concept) => concept.id).filter((id) => id !== BACKPRESSURE.conceptId);
    expect(CONCEPT_DRILLS.map((drill) => drill.conceptId)).toEqual(expected);
    for (const id of expected) expect(questionFor(id)).toBeTruthy();
    expect(drillFor(BACKPRESSURE.conceptId)).toBeUndefined();
  });

  it.each(CONCEPT_DRILLS.map((drill) => [drill.conceptId, drill] as const))("%s is complete", (_id, drill) => {
    for (const options of [drill.predict.options, drill.apply.options]) {
      expect(options).toHaveLength(3);
      expect(options.filter((option) => option.correct)).toHaveLength(1);
    }
    expect(drill.watch.steps).toHaveLength(5);
    expect(drill.fix.choices).toHaveLength(3);
    const working = drill.fix.choices.filter((choice) => choice.works);
    expect(working.length).toBeGreaterThan(0);
    expect(working.length).toBeLessThan(3);
    for (const choice of drill.fix.choices) expect(Boolean(choice.cost)).toBe(choice.works);
    expect(new Set(drill.explain.ideas.map((item) => item.id)).size).toBe(3);
  });

  it("does not give answers away by position or length", () => {
    const sets: DrillOption[][] = CONCEPT_DRILLS.flatMap((drill) => [drill.predict.options, drill.apply.options]);
    const positions = [0, 1, 2].map((index) => sets.filter((options) => options[index]!.correct).length);
    for (const count of positions) expect(count).toBeGreaterThanOrEqual(8);
    const longest = sets.filter((options) => {
      const right = options.find((option) => option.correct)!;
      return options.every((option) => option === right || option.text.length < right.text.length);
    });
    expect(longest.length / sets.length).toBeLessThan(0.6);
  });
});
