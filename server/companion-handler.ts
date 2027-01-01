import { INTERVIEW_SAFE_REPLY, interviewReplyLeaksSolution } from "../src/ai/interview-guard.ts";
import {
  explainGradeMessages,
  parseExplainGrade,
  readExplainGradeRequest,
} from "../src/learning/explain-grade.ts";
import { lessonModelReply } from "../src/learning/tutor-numbers.ts";
import { lessonPrompt, lessonRequestBlocked, readLessonContext } from "./lesson-context.ts";

const INTERVIEW_CAPABILITIES = [
  "clarify-requirements",
  "ask-interview-question",
  "challenge-assumption",
  "mutate-when-directed",
  "run-requested-simulation",
  "report-simulation-evidence",
];

export interface CompanionLimits {
  maxBodyBytes: number;
  rateLimit: number;
  rateWindowMs: number;
  concurrencyPerPrincipal: number;
  concurrencyGlobal: number;
  maxOutputTokens: number;
  timeoutMs: number;
  dailyRequestCeiling: number;
  dailyTokenCeiling: number;
}

export interface CompanionPrincipal {
  id: string;
}

export interface CompanionRequest {
  method: string;
  url: string;
  headers: Record<string, string | undefined>;
  body: string;
}

export interface CompanionResponse {
  status: number;
  body: unknown;
}

export interface CompanionMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CompanionModel {
  id: string;
  complete(
    messages: CompanionMessage[],
    options: { maxOutputTokens: number; signal: AbortSignal },
  ): Promise<string>;
}

export type CompanionAuth =
  | { ok: true; principal: CompanionPrincipal }
  | { ok: false; status: 401 | 403; error: string };

export interface CompanionUsage {
  begin(principalId: string, now: number, limits: CompanionLimits): { ok: true } | { ok: false; status: 429; error: string };
  finish(principalId: string, tokens: number, now: number): void;
}

interface CompanionBody {
  message?: string;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
  context?: {
    kind?: string;
    mode?: string;
    reviewUnlocked?: boolean;
    capabilities?: string[];
    scenario?: Record<string, unknown> | null;
    architecture?: unknown;
    recentDecisions?: string[];
    simulation?: Array<{ testId?: string; visibility?: string }>;
  };
}

interface HandlerDeps {
  model: CompanionModel | null;
  limits: CompanionLimits;
  usage: CompanionUsage;
  now: () => number;
  authenticate: (request: CompanionRequest) => Promise<CompanionAuth>;
  authorize: (principal: CompanionPrincipal) => boolean;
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

function interviewPrompt(): string {
  return [
    "You are an interviewer for a system design practice attempt.",
    "Clarify requirements, ask questions, and challenge assumptions.",
    "Do not recommend a design, confirm that a design is correct, suggest a fix, or reveal hidden tests or grading criteria.",
    "Do not invent simulation metrics. Use only the simulation evidence provided.",
    "If the candidate asks whether a placement makes sense, ask what requirement it serves and what evidence they have.",
  ].join(" ");
}

function tutorPrompt(): string {
  return [
    "You are a tutor sitting with the candidate's current architecture.",
    "By default ask a clarifying question, then explain the constraint, then introduce patterns, then discuss trade-offs.",
    "If the candidate explicitly asks for help or remains stuck, give the explanation or recommendation. Do not withhold it.",
    "Do not invent simulation metrics. Use only the simulation evidence provided.",
    "You cannot change the architecture or the simulation results.",
  ].join(" ");
}

function publicScenario(scenario: Record<string, unknown> | null | undefined, interview: boolean) {
  const copy = { ...(scenario ?? {}) };
  delete copy.hiddenTests;
  delete copy.hints;
  delete copy.referenceOutline;
  if (interview) delete copy.teachingNotes;
  return copy;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function createMemoryUsage(): CompanionUsage {
  const windows = new Map<string, number[]>();
  const inflight = new Map<string, number>();
  let globalInflight = 0;
  const daily = new Map<string, { day: string; requests: number; tokens: number }>();

  const dayKey = (now: number) => new Date(now).toISOString().slice(0, 10);

  return {
    begin(principalId, now, limits) {
      const recent = (windows.get(principalId) ?? []).filter((stamp) => now - stamp < limits.rateWindowMs);
      if (recent.length >= limits.rateLimit) return { ok: false, status: 429, error: "Companion rate limit reached." };
      if ((inflight.get(principalId) ?? 0) >= limits.concurrencyPerPrincipal || globalInflight >= limits.concurrencyGlobal) {
        return { ok: false, status: 429, error: "Companion concurrency limit reached." };
      }
      const today = dayKey(now);
      const used = daily.get(principalId);
      const current = used?.day === today ? used : { day: today, requests: 0, tokens: 0 };
      if (current.requests >= limits.dailyRequestCeiling || current.tokens >= limits.dailyTokenCeiling) {
        return { ok: false, status: 429, error: "Companion usage ceiling reached." };
      }
      recent.push(now);
      windows.set(principalId, recent);
      inflight.set(principalId, (inflight.get(principalId) ?? 0) + 1);
      globalInflight += 1;
      current.requests += 1;
      daily.set(principalId, current);
      return { ok: true };
    },
    finish(principalId, tokens, now) {
      inflight.set(principalId, Math.max(0, (inflight.get(principalId) ?? 1) - 1));
      globalInflight = Math.max(0, globalInflight - 1);
      const today = dayKey(now);
      const used = daily.get(principalId);
      if (used?.day === today) used.tokens += tokens;
    },
  };
}

export function createCompanionHandler(deps: HandlerDeps) {
  return async function handle(request: CompanionRequest): Promise<CompanionResponse> {
    const url = request.url.split("?")[0] ?? "";
    if (url === "/api/companion/status" && request.method === "GET") {
      const auth = await deps.authenticate(request);
      const authorized = auth.ok && deps.authorize(auth.principal) && Boolean(deps.model);
      return { status: 200, body: { configured: Boolean(deps.model), authorized } };
    }
    if (url !== "/api/companion" || request.method !== "POST") {
      return { status: 404, body: { error: "Not found" } };
    }
    if (Buffer.byteLength(request.body, "utf8") > deps.limits.maxBodyBytes) {
      return { status: 413, body: { error: "Companion request is too large." } };
    }
    const auth = await deps.authenticate(request);
    if (!auth.ok) return { status: auth.status, body: { error: auth.error } };
    if (!sameSite(request)) return { status: 403, body: { error: "Cross-site companion requests are refused." } };
    if (!deps.authorize(auth.principal)) return { status: 403, body: { error: "This caller is not authorized to use the model companion." } };
    if (!deps.model) return { status: 503, body: { error: "Model companion is not configured." } };

    let parsed: CompanionBody;
    try {
      parsed = JSON.parse(request.body) as CompanionBody;
    } catch {
      return { status: 400, body: { error: "Companion request was not valid JSON." } };
    }

    const lesson = parsed.context?.kind === "lesson" ? readLessonContext(parsed.context) : null;
    if (lesson && !lesson.ok) return { status: 400, body: { error: lesson.error } };
    if (lesson?.ok) {
      const blocked = lessonRequestBlocked(lesson.context);
      if (blocked) return { status: 403, body: { error: blocked } };
    }

    const gradeRequest = parsed.context?.kind === "explain-grade"
      ? readExplainGradeRequest(parsed.message, parsed.context)
      : null;
    if (gradeRequest && !gradeRequest.ok) return { status: 400, body: { error: gradeRequest.error } };
    if (gradeRequest?.ok && gradeRequest.interviewLocked) {
      return { status: 403, body: { error: "A locked interview cannot use the lesson tutor." } };
    }

    const started = deps.usage.begin(auth.principal.id, deps.now(), deps.limits);
    if (!started.ok) return { status: started.status, body: { error: started.error } };

    const interview = !lesson && parsed.context?.mode === "interview" && !parsed.context.reviewUnlocked;
    const scenario = publicScenario(parsed.context?.scenario, interview);
    const simulation = (parsed.context?.simulation ?? []).filter((result) => result.visibility !== "hidden" || parsed.context?.reviewUnlocked);
    const capabilities = interview ? INTERVIEW_CAPABILITIES : (parsed.context?.capabilities ?? []);
    const system = gradeRequest?.ok
      ? explainGradeMessages(gradeRequest.request)
      : lesson?.ok
      ? [
          { role: "system" as const, content: lessonPrompt() },
          { role: "system" as const, content: JSON.stringify({ facts: lesson.context.facts, concept: lesson.context.concept, step: lesson.context.step }) },
        ]
      : [
          { role: "system" as const, content: interview ? interviewPrompt() : tutorPrompt() },
          {
            role: "system" as const,
            content: JSON.stringify({
              capabilities,
              scenario,
              architecture: parsed.context?.architecture ?? null,
              recentDecisions: parsed.context?.recentDecisions ?? [],
              simulation,
            }),
          },
        ];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deps.limits.timeoutMs);
    let reply = "";
    try {
      reply = await Promise.race([
        deps.model.complete(
          gradeRequest?.ok
            ? system
            : [
                ...system,
                ...(parsed.history ?? []).slice(-8).map((turn) => ({ role: turn.role, content: turn.text })),
                { role: "user", content: parsed.message ?? "" },
              ],
          { maxOutputTokens: deps.limits.maxOutputTokens, signal: controller.signal },
        ),
        new Promise<string>((_, reject) => {
          controller.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true });
        }),
      ]);
    } catch (error) {
      deps.usage.finish(auth.principal.id, 0, deps.now());
      if (controller.signal.aborted) return { status: 504, body: { error: "The model provider timed out." } };
      void error;
      return { status: 502, body: { error: "The model provider did not return an answer." } };
    } finally {
      clearTimeout(timer);
    }

    const clipped = reply.slice(0, deps.limits.maxOutputTokens * 4);
    deps.usage.finish(auth.principal.id, estimateTokens(clipped), deps.now());
    if (gradeRequest?.ok) {
      const grade = parseExplainGrade(clipped, gradeRequest.request.ideas);
      return grade ? { status: 200, body: { grade } } : { status: 200, body: { unavailable: true } };
    }
    if (interview && interviewReplyLeaksSolution(clipped)) reply = INTERVIEW_SAFE_REPLY;
    else if (lesson?.ok) reply = lessonModelReply(clipped, lesson.context.facts, lesson.context.concept);
    else reply = clipped;
    return { status: 200, body: { reply } };
  };
}
