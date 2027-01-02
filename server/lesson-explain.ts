import { BACKPRESSURE } from "../src/learning/backpressure-lesson.ts";
import { drillFor } from "../src/learning/concept-drills.ts";
import type { ExplainIdea } from "../src/learning/explain-grade.ts";

export const LESSON_GRADE_ANSWER_LIMIT = 2_000;

export interface LessonExplain {
  question: string;
  ideas: ExplainIdea[];
}

export function lessonExplain(conceptId: string): LessonExplain | null {
  if (conceptId === BACKPRESSURE.conceptId) {
    return {
      question: BACKPRESSURE.explain.heading,
      ideas: BACKPRESSURE.ideas.map((idea) => ({ id: idea.id, text: idea.text })),
    };
  }
  const drill = drillFor(conceptId);
  if (!drill) return null;
  return {
    question: drill.explain.heading,
    ideas: drill.explain.ideas.map((idea) => ({ id: idea.id, text: idea.text })),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function readLessonGradeBody(
  value: unknown,
): { ok: true; conceptId: string; answer: string } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: "Lesson grade request is malformed." };
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes("conceptId") || !keys.includes("answer")) {
    return { ok: false, error: "Lesson grade request is malformed." };
  }
  if (typeof value.conceptId !== "string" || typeof value.answer !== "string") {
    return { ok: false, error: "Lesson grade request is malformed." };
  }
  const conceptId = value.conceptId.trim();
  const answer = value.answer.trim();
  if (!conceptId || !answer) return { ok: false, error: "Lesson grade request is malformed." };
  if (answer.length > LESSON_GRADE_ANSWER_LIMIT) return { ok: false, error: "Lesson grade answer is too long." };
  if (!lessonExplain(conceptId)) return { ok: false, error: "Lesson grade request is malformed." };
  return { ok: true, conceptId, answer };
}

export function bindIsLoopback(host: string | boolean | undefined): boolean {
  if (host === undefined || host === false) return true;
  if (host === true) return false;
  const value = host.trim().toLowerCase();
  return value === "127.0.0.1" || value === "localhost" || value === "::1" || value === "[::1]";
}
