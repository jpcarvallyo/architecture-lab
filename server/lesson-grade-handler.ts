import { explainGradeMessages, parseExplainGrade } from "../src/learning/explain-grade.ts";
import type {
  CompanionAuth,
  CompanionLimits,
  CompanionModel,
  CompanionRequest,
  CompanionResponse,
  CompanionUsage,
} from "./companion-handler.ts";
import { lessonExplain, readLessonGradeBody } from "./lesson-explain.ts";

const LESSON_GRADE_PRINCIPAL = "lesson-grade";

interface LessonGradeDeps {
  model: CompanionModel | null;
  limits: CompanionLimits;
  usage: CompanionUsage;
  now: () => number;
  providerCallsAuthorized: boolean;
  loopback: boolean;
  authenticate: (request: CompanionRequest) => Promise<CompanionAuth>;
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
  const gradingOpen = () => Boolean(deps.model) && deps.providerCallsAuthorized;

  const refuseRemote = async (request: CompanionRequest): Promise<CompanionResponse | null> => {
    if (deps.loopback) return null;
    const auth = await deps.authenticate(request);
    if (!auth.ok) return { status: auth.status, body: { error: auth.error } };
    return null;
  };

  return async function handle(request: CompanionRequest): Promise<CompanionResponse> {
    const url = request.url.split("?")[0] ?? "";
    if (url === "/api/lesson-grade/status" && request.method === "GET") {
      const refused = await refuseRemote(request);
      if (refused) return refused;
      return { status: 200, body: { available: gradingOpen() } };
    }
    if (url !== "/api/lesson-grade" || request.method !== "POST") {
      return { status: 404, body: { error: "Not found" } };
    }
    if (Buffer.byteLength(request.body, "utf8") > deps.limits.maxBodyBytes) {
      return { status: 413, body: { error: "Companion request is too large." } };
    }
    if (!sameSite(request)) return { status: 403, body: { error: "Cross-site companion requests are refused." } };
    if (!deps.providerCallsAuthorized) {
      return { status: 403, body: { error: "This caller is not authorized to use the model companion." } };
    }
    const refused = await refuseRemote(request);
    if (refused) return refused;
    if (!deps.model) return { status: 503, body: { error: "Model companion is not configured." } };

    let parsed: unknown;
    try {
      parsed = JSON.parse(request.body) as unknown;
    } catch {
      return { status: 400, body: { error: "Companion request was not valid JSON." } };
    }

    const gradeBody = readLessonGradeBody(parsed);
    if (!gradeBody.ok) return { status: 400, body: { error: gradeBody.error } };
    const explain = lessonExplain(gradeBody.conceptId);
    if (!explain) return { status: 400, body: { error: "Lesson grade request is malformed." } };

    const started = deps.usage.begin(LESSON_GRADE_PRINCIPAL, deps.now(), deps.limits);
    if (!started.ok) return { status: started.status, body: { error: started.error } };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deps.limits.timeoutMs);
    let reply = "";
    try {
      reply = await Promise.race([
        deps.model.complete(explainGradeMessages({
          question: explain.question,
          answer: gradeBody.answer,
          ideas: explain.ideas,
        }), {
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
    const grade = parseExplainGrade(clipped, explain.ideas);
    return grade ? { status: 200, body: { grade } } : { status: 200, body: { unavailable: true } };
  };
}
