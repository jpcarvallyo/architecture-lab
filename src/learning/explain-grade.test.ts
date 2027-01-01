import { describe, expect, it } from "vitest";
import {
  EXPLAIN_GRADE_UNAVAILABLE,
  gradeExplainAnswer,
  parseExplainGrade,
  type ExplainIdea,
} from "./explain-grade";

const ideas: ExplainIdea[] = [
  { id: "no-answer", text: "No answer doesn’t mean it failed. It means you don’t know." },
  { id: "same-key", text: "Every retry carries the same key, so the repeat is recognized." },
  { id: "save-first", text: "The key is saved before the action, so a crash can’t lose it." },
];

const valid = {
  covered: ["no-answer", "same-key"],
  missed: ["save-first"],
  note: "You named the unknown result and the shared key, but not saving the key first.",
};

describe("explain grade parser", () => {
  it("accepts a partition of the lesson idea ids and a short note", () => {
    expect(parseExplainGrade(JSON.stringify(valid), ideas)).toEqual(valid);
  });

  it("reads JSON wrapped in a markdown fence", () => {
    const wrapped = "```json\n" + JSON.stringify(valid) + "\n```";
    expect(parseExplainGrade(wrapped, ideas)).toEqual(valid);
  });

  it("rejects unknown idea ids", () => {
    expect(parseExplainGrade(JSON.stringify({
      ...valid,
      covered: ["no-answer", "invented-idea"],
      missed: ["same-key", "save-first"],
    }), ideas)).toBeNull();
  });

  it("rejects an overlapping or incomplete idea split", () => {
    expect(parseExplainGrade(JSON.stringify({
      covered: ["no-answer"],
      missed: ["no-answer", "same-key"],
      note: "Incomplete.",
    }), ideas)).toBeNull();
    expect(parseExplainGrade(JSON.stringify({
      covered: ["no-answer"],
      missed: ["same-key"],
      note: "Left one idea out.",
    }), ideas)).toBeNull();
  });

  it("rejects a missing note or a non-object reply", () => {
    expect(parseExplainGrade(JSON.stringify({ covered: ["no-answer"], missed: ["same-key", "save-first"] }), ideas)).toBeNull();
    expect(parseExplainGrade("not json", ideas)).toBeNull();
    expect(parseExplainGrade(JSON.stringify(["no-answer"]), ideas)).toBeNull();
  });
});

describe("explain grade fallback", () => {
  const request = {
    question: "A teammate says the queue never loses a job.",
    answer: "A timeout does not prove the charge failed, so retries need the same key.",
    ideas,
  };

  it("keeps the self-check path when the model is off", async () => {
    const result = await gradeExplainAnswer(request, null);
    expect(result).toEqual({ ok: false, unavailable: EXPLAIN_GRADE_UNAVAILABLE });
  });

  it("falls back when the model returns a bad shape", async () => {
    const result = await gradeExplainAnswer(request, {
      complete: async () => JSON.stringify({ covered: ["made-up"], missed: [], note: "Looks fine." }),
    });
    expect(result).toEqual({ ok: false, unavailable: EXPLAIN_GRADE_UNAVAILABLE });
  });

  it("returns the parsed grade when the model reply is usable", async () => {
    const result = await gradeExplainAnswer(request, {
      complete: async () => JSON.stringify(valid),
    });
    expect(result).toEqual({ ok: true, grade: valid });
  });

  it("sends only the question, answer, and current idea ids and texts", async () => {
    let seen = "";
    await gradeExplainAnswer(request, {
      complete: async (messages) => {
        seen = messages.map((message) => message.content).join("\n");
        return JSON.stringify(valid);
      },
    });
    expect(seen).toContain(request.question);
    expect(seen).toContain(request.answer);
    expect(seen).toContain("no-answer");
    expect(seen).toContain(ideas[0]!.text);
    expect(seen).not.toContain("Sending with the campaign");
    expect(seen).not.toContain("hiddenTests");
  });
});
