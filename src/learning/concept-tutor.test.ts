import { describe, expect, it } from "vitest";
import { conceptById } from "../concepts/library";
import { CONCEPT_TUTOR_QUESTIONS, conceptAnswerFor, matchConceptQuestion } from "./concept-tutor";

describe("concept tutor", () => {
  it("answers only from existing library fields", () => {
    const concept = conceptById("backpressure");
    expect(concept).toBeTruthy();
    expect(conceptAnswerFor("problem", concept!)).toBe(`${concept!.constraint} ${concept!.pattern}`);
    expect(conceptAnswerFor("cost", concept!)).toBe(concept!.tradeoff);
    expect(conceptAnswerFor("when", concept!)).toBe(concept!.whenToUse.join(" "));
    expect(conceptAnswerFor("example", concept!)).toBe(concept!.analogy);
  });

  it("matches the four built-in questions and leaves the rest alone", () => {
    expect(matchConceptQuestion("What problem does this solve?")).toBe("problem");
    expect(matchConceptQuestion("Give me an everyday example")).toBe("example");
    expect(matchConceptQuestion("who invented queues?")).toBeNull();
    expect(CONCEPT_TUTOR_QUESTIONS).toHaveLength(4);
  });
});
