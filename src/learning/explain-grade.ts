export const EXPLAIN_GRADE_UNAVAILABLE = "AI grading is unavailable.";
export const EXPLAIN_GRADE_FAILED = "Grading didn't work. Use the checklist above.";
export const EXPLAIN_GRADE_NOTE_LIMIT = 280;

export interface ExplainIdea {
  id: string;
  text: string;
}

export interface ExplainGrade {
  covered: string[];
  missed: string[];
  note: string;
}

export interface ExplainGradeRequest {
  question: string;
  answer: string;
  ideas: ExplainIdea[];
}

export interface ExplainGradeModel {
  complete(messages: Array<{ role: "system" | "user"; content: string }>): Promise<string>;
}

export type ExplainGradeResult =
  | { ok: true; grade: ExplainGrade }
  | { ok: false; unavailable: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const source = (fenced?.[1] ?? trimmed).trim();
  try {
    return JSON.parse(source);
  } catch {
    const start = source.indexOf("{");
    const end = source.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(source.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

function readIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) return null;
  return value.map((item) => item.trim());
}

function unique(ids: string[]): boolean {
  return new Set(ids).size === ids.length;
}

export function parseExplainGrade(raw: string, ideas: ExplainIdea[]): ExplainGrade | null {
  const parsed = extractJson(raw);
  if (!isRecord(parsed)) return null;
  const covered = readIds(parsed.covered);
  const missed = readIds(parsed.missed);
  if (!covered || !missed || typeof parsed.note !== "string") return null;
  const note = parsed.note.trim();
  if (!note) return null;
  const expected = ideas.map((idea) => idea.id);
  if (expected.length === 0 || new Set(expected).size !== expected.length) return null;
  if (!unique(covered) || !unique(missed)) return null;
  if (covered.some((id) => missed.includes(id))) return null;
  const reported = [...covered, ...missed];
  if (reported.length !== expected.length) return null;
  if (reported.some((id) => !expected.includes(id))) return null;
  if (expected.some((id) => !reported.includes(id))) return null;
  return {
    covered,
    missed,
    note: note.slice(0, EXPLAIN_GRADE_NOTE_LIMIT),
  };
}

export function explainGradeMessages(request: ExplainGradeRequest): Array<{ role: "system" | "user"; content: string }> {
  return [
    {
      role: "system",
      content: [
        "You grade whether a learner's explanation covers the given ideas.",
        "Judge idea coverage only. Ignore writing style, grammar, and spoken-language roughness.",
        "Return only JSON with keys covered, missed, and note.",
        "covered and missed must be arrays of the given idea ids and together must include every given id exactly once.",
        "Do not invent idea ids. note is one short sentence about coverage.",
      ].join(" "),
    },
    {
      role: "user",
      content: JSON.stringify({
        question: request.question,
        answer: request.answer,
        ideas: request.ideas.map((idea) => ({ id: idea.id, text: idea.text })),
      }),
    },
  ];
}

const GRADE_CONTEXT_KEYS = ["kind", "question", "ideas", "interviewLocked"] as const;
const GRADE_IDEA_KEYS = ["id", "text"] as const;

function extraKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).some((key) => !allowed.includes(key));
}

function readIdea(value: unknown): ExplainIdea | null {
  if (!isRecord(value) || extraKeys(value, GRADE_IDEA_KEYS)) return null;
  if (typeof value.id !== "string" || typeof value.text !== "string") return null;
  const id = value.id.trim();
  const text = value.text.trim();
  if (!id || !text) return null;
  return { id, text };
}

export function readExplainGradeRequest(
  message: unknown,
  context: unknown,
): { ok: true; request: ExplainGradeRequest; interviewLocked: boolean } | { ok: false; error: string } {
  if (!isRecord(context) || context.kind !== "explain-grade" || extraKeys(context, GRADE_CONTEXT_KEYS)) {
    return { ok: false, error: "Explain grade context is malformed." };
  }
  if (typeof context.question !== "string" || !context.question.trim()) {
    return { ok: false, error: "Explain grade context is malformed." };
  }
  if (!Array.isArray(context.ideas) || context.ideas.length < 1 || context.ideas.length > 8) {
    return { ok: false, error: "Explain grade context is malformed." };
  }
  const ideas = context.ideas.map(readIdea);
  if (ideas.some((idea) => idea === null)) return { ok: false, error: "Explain grade context is malformed." };
  const typed = ideas as ExplainIdea[];
  if (new Set(typed.map((idea) => idea.id)).size !== typed.length) {
    return { ok: false, error: "Explain grade context is malformed." };
  }
  if (typeof message !== "string" || !message.trim()) {
    return { ok: false, error: "Explain grade context is malformed." };
  }
  if (context.interviewLocked !== undefined && typeof context.interviewLocked !== "boolean") {
    return { ok: false, error: "Explain grade context is malformed." };
  }
  return {
    ok: true,
    request: {
      question: context.question.trim(),
      answer: message.trim(),
      ideas: typed,
    },
    interviewLocked: context.interviewLocked === true,
  };
}

export async function gradeExplainAnswer(
  request: ExplainGradeRequest,
  model: ExplainGradeModel | null,
): Promise<ExplainGradeResult> {
  if (!model) return { ok: false, unavailable: EXPLAIN_GRADE_UNAVAILABLE };
  try {
    const reply = await model.complete(explainGradeMessages(request));
    const grade = parseExplainGrade(reply, request.ideas);
    if (!grade) return { ok: false, unavailable: EXPLAIN_GRADE_UNAVAILABLE };
    return { ok: true, grade };
  } catch {
    return { ok: false, unavailable: EXPLAIN_GRADE_UNAVAILABLE };
  }
}
