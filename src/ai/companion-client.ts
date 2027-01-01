import {
  parseExplainGrade,
  type ExplainGrade,
  type ExplainGradeRequest,
} from "../learning/explain-grade";
import type { CompanionContext } from "./policy";

export async function modelCompanionAvailable(): Promise<boolean> {
  try {
    const response = await fetch("/api/companion/status");
    if (!response.ok) return false;
    const body = (await response.json()) as { configured?: boolean; authorized?: boolean };
    return Boolean(body.configured && body.authorized);
  } catch {
    return false;
  }
}

export async function requestModelReply(input: {
  message: string;
  history: Array<{ role: "user" | "assistant"; text: string }>;
  context: CompanionContext;
}): Promise<string | null> {
  return postCompanion(input);
}

export interface LessonCompanionRequest {
  message: string;
  history: Array<{ role: "user" | "assistant"; text: string }>;
  context: {
    kind: "lesson";
    step: "predict" | "watch" | "fix" | "explain" | "apply" | "handbook";
    facts: Record<string, unknown>;
    concept: {
      title: string;
      constraint: string;
      pattern: string;
      tradeoff: string;
      whenToUse: string[];
      analogy: string;
      summary: string;
    };
    interviewLocked?: boolean;
    watchDone?: boolean;
    pickedRight?: boolean;
  };
}

export async function requestLessonReply(input: LessonCompanionRequest): Promise<string | null> {
  return postCompanion(input);
}

export async function lessonGradeAvailable(): Promise<boolean> {
  try {
    const response = await fetch("/api/lesson-grade/status");
    if (!response.ok) return false;
    const body = (await response.json()) as { available?: boolean };
    return Boolean(body.available);
  } catch {
    return false;
  }
}

export async function requestExplainGrade(
  input: ExplainGradeRequest & { interviewLocked?: boolean },
): Promise<ExplainGrade | null> {
  try {
    const response = await fetch("/api/lesson-grade", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: input.answer,
        context: {
          kind: "explain-grade",
          question: input.question,
          ideas: input.ideas.map((idea) => ({ id: idea.id, text: idea.text })),
          interviewLocked: input.interviewLocked === true,
        },
      }),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { grade?: unknown; unavailable?: boolean };
    if (body.unavailable || body.grade === undefined) return null;
    return parseExplainGrade(JSON.stringify(body.grade), input.ideas);
  } catch {
    return null;
  }
}

async function postCompanion(input: unknown): Promise<string | null> {
  try {
    const response = await fetch("/api/companion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { reply?: string };
    return body.reply?.trim() || null;
  } catch {
    return null;
  }
}
