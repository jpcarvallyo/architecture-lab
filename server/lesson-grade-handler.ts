import {
  explainGradeMessages,
  parseExplainGrade,
  readExplainGradeRequest,
} from "../src/learning/explain-grade.ts";
import type {
  CompanionLimits,
  CompanionModel,
  CompanionRequest,
  CompanionResponse,
  CompanionUsage,
} from "./companion-handler.ts";

const LESSON_GRADE_PRINCIPAL = "lesson-grade";

interface LessonGradeDeps {
  model: CompanionModel | null;
  limits: CompanionLimits;
  usage: CompanionUsage;
  now: () => number;
}

function header(request: CompanionRequest, name: string): string | undefined {
  const match = Object.entries(request.headers).find(([key]) => key.toLowerCase() === name);
  return match?.[1];
}

function sameSite(request: CompanionRequest): boolean {
  const site = header(request, "sec-fetch-site");
  if (!site) return true;
  return site === "same-origin" || site === "none";
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function createLessonGradeHandler(deps: LessonGradeDeps) {
  return async function handle(request: CompanionRequest): Promise<CompanionResponse> {
    const url = request.url.split("?")[0] ?? "";
    if (url === "/api/lesson-grade/status" && request.method === "GET") {
      return { status: 200, body: { available: Boolean(deps.model) } };
    }
    if (url !== "/api/lesson-grade" || request.method !== "POST") {
      return { status: 404, body: { error: "Not found" } };
    }
    if (Buffer.byteLength(request.body, "utf8") > deps.limits.maxBodyBytes) {
      return { status: 413, body: { error: "Companion request is too large." } };
    }
    if (!sameSite(request)) return { status: 403, body: { error: "Cross-site companion requests are refused." } };
    if (!deps.model) return { status: 503, body: { error: "Model companion is not configured." } };

    let parsed: { message?: unknown; context?: unknown };
    try {
      parsed = JSON.parse(request.body) as { message?: unknown; context?: unknown };
    } catch {
      return { status: 400, body: { error: "Companion request was not valid JSON." } };
    }

    const gradeRequest = readExplainGradeRequest(parsed.message, parsed.context);
    if (!gradeRequest.ok) return { status: 400, body: { error: gradeRequest.error } };
    if (gradeRequest.interviewLocked) {
      return { status: 403, body: { error: "A locked interview cannot use the lesson tutor." } };
    }

    const started = deps.usage.begin(LESSON_GRADE_PRINCIPAL, deps.now(), deps.limits);
    if (!started.ok) return { status: started.status, body: { error: started.error } };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deps.limits.timeoutMs);
    let reply = "";
    try {
      reply = await Promise.race([
        deps.model.complete(explainGradeMessages(gradeRequest.request), {
          maxOutputTokens: deps.limits.maxOutputTokens,
          signal: controller.signal,
        }),
        new Promise<string>((_, reject) => {
          controller.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true });
        }),
      ]);
    } catch (error) {
      deps.usage.finish(LESSON_GRADE_PRINCIPAL, 0, deps.now());
      if (controller.signal.aborted) return { status: 504, body: { error: "The model provider timed out." } };
      void error;
      return { status: 502, body: { error: "The model provider did not return an answer." } };
    } finally {
      clearTimeout(timer);
    }

    const clipped = reply.slice(0, deps.limits.maxOutputTokens * 4);
    deps.usage.finish(LESSON_GRADE_PRINCIPAL, estimateTokens(clipped), deps.now());
    const grade = parseExplainGrade(clipped, gradeRequest.request.ideas);
    return grade ? { status: 200, body: { grade } } : { status: 200, body: { unavailable: true } };
  };
}
