import { describe, expect, it } from "vitest";
import { createCompanionHandler, createMemoryUsage, type CompanionLimits } from "./companion-handler.ts";

const limits: CompanionLimits = {
  maxBodyBytes: 2_000,
  rateLimit: 2,
  rateWindowMs: 60_000,
  concurrencyPerPrincipal: 1,
  concurrencyGlobal: 1,
  maxOutputTokens: 40,
  timeoutMs: 40,
  dailyRequestCeiling: 4,
  dailyTokenCeiling: 80,
};

function setup(options?: { reply?: string; hang?: boolean; authorized?: boolean; model?: boolean }) {
  const calls: Array<{ messages: Array<{ role: string; content: string }>; maxOutputTokens: number }> = [];
  let now = 5_000;
  const handler = createCompanionHandler({
    limits,
    usage: createMemoryUsage(),
    now: () => now,
    model:
      options?.model === false
        ? null
        : {
            id: "fake",
            async complete(messages, completeOptions) {
              calls.push({ messages, maxOutputTokens: completeOptions.maxOutputTokens });
              if (options?.hang) await new Promise((resolve) => setTimeout(resolve, 200));
              return options?.reply ?? "Which requirement does this placement serve?";
            },
          },
    authenticate: async (request) => {
      if (request.headers.authorization === "Bearer allowed") return { ok: true, principal: { id: "viewer-1" } };
      if (request.headers.authorization === "Bearer other") return { ok: true, principal: { id: "viewer-2" } };
      return { ok: false, status: 401, error: "Authentication required." };
    },
    authorize: (principal) => options?.authorized !== false && principal.id === "viewer-1",
  });
  return {
    handler,
    calls,
    advance(ms: number) {
      now += ms;
    },
  };
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return {
    method: "POST",
    url: "/api/companion",
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  };
}

const allowed = { authorization: "Bearer allowed" };

describe("companion handler", () => {
  it("refuses a same-origin request that is not authenticated and does not call the provider", async () => {
    const { handler, calls } = setup();
    const response = await handler(post({ message: "Does this make sense?", context: { mode: "tutor" } }));
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("refuses an authenticated caller who is not authorized and does not call the provider", async () => {
    const { handler, calls } = setup();
    const response = await handler(post({ message: "Does this make sense?" }, { authorization: "Bearer other" }));
    expect(response.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("calls the provider only after authentication and authorization, with an output-token cap", async () => {
    const { handler, calls } = setup();
    const response = await handler(post({ message: "Does this make sense?", context: { mode: "tutor" } }, allowed));
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ reply: "Which requirement does this placement serve?" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.maxOutputTokens).toBe(40);
  });

  it("rejects an oversized body before calling the provider", async () => {
    const { handler, calls } = setup();
    const response = await handler(post("x".repeat(2_400), allowed));
    expect(response.status).toBe(413);
    expect(calls).toHaveLength(0);
  });

  it("enforces the request rate limit", async () => {
    const { handler, calls } = setup();
    const body = { message: "Ask", context: { mode: "tutor" } };
    expect((await handler(post(body, allowed))).status).toBe(200);
    expect((await handler(post(body, allowed))).status).toBe(200);
    const limited = await handler(post(body, allowed));
    expect(limited.status).toBe(429);
    expect(calls).toHaveLength(2);
  });

  it("enforces the concurrency limit", async () => {
    const { handler, calls } = setup({ hang: true });
    const body = { message: "Ask", context: { mode: "tutor" } };
    const first = handler(post(body, allowed));
    await new Promise((resolve) => setTimeout(resolve, 10));
    const second = await handler(post(body, allowed));
    expect(second.status).toBe(429);
    expect((await first).status).toBe(504);
    expect(calls).toHaveLength(1);
  });

  it("times out a provider call", async () => {
    const { handler } = setup({ hang: true });
    const response = await handler(post({ message: "Ask", context: { mode: "tutor" } }, allowed));
    expect(response.status).toBe(504);
  });

  it("enforces the daily request ceiling", async () => {
    const { handler, calls, advance } = setup();
    const body = { message: "Ask", context: { mode: "tutor" } };
    for (let index = 0; index < 4; index += 1) {
      advance(60_000);
      expect((await handler(post(body, allowed))).status).toBe(200);
    }
    advance(60_000);
    const blocked = await handler(post(body, allowed));
    expect(blocked.status).toBe(429);
    expect(calls).toHaveLength(4);
  });

  it("strips hidden interview material before the provider sees the request", async () => {
    const { handler, calls } = setup();
    const response = await handler(
      post(
        {
          message: "What does the prompt require?",
          context: {
            mode: "interview",
            reviewUnlocked: false,
            capabilities: ["recommend-design"],
            scenario: {
              title: "Documents",
              hiddenTests: [{ id: "secret" }],
              hints: ["add a queue"],
              teachingNotes: "use a queue",
              referenceOutline: "queue then workers",
            },
            simulation: [
              { testId: "public", visibility: "public" },
              { testId: "hidden", visibility: "hidden" },
            ],
          },
        },
        allowed,
      ),
    );
    expect(response.status).toBe(200);
    const payload = calls[0]?.messages.map((message) => message.content).join("\n") ?? "";
    expect(payload).not.toContain("secret");
    expect(payload).not.toContain("add a queue");
    expect(payload).not.toContain("queue then workers");
    expect(payload).not.toContain("recommend-design");
    expect(payload).not.toContain("\"testId\":\"hidden\"");
    expect(payload).toContain("clarify-requirements");
  });

  it("replaces an interview reply that leaks a solution", async () => {
    const { handler } = setup({ reply: "You should add a queue." });
    const response = await handler(post({ message: "Does this make sense?", context: { mode: "interview", reviewUnlocked: false } }, allowed));
    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).toContain("will not confirm a design");
    expect(JSON.stringify(response.body)).not.toContain("add a queue");
  });

  it("does not report the model as authorized to an unauthenticated status check", async () => {
    const { handler, calls } = setup();
    const response = await handler({ method: "GET", url: "/api/companion/status", headers: {}, body: "" });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ configured: true, authorized: false });
    expect(calls).toHaveLength(0);
  });

  it("answers a lesson request with the lesson prompt", async () => {
    const { handler, calls } = setup({ reply: "The wait follows the queue." });
    const response = await handler(post({
      message: "Why is the wait like this?",
      context: {
        kind: "lesson",
        step: "fix",
        facts: { arrivalsPerSecond: 400, finishedCapacityPerSecond: 120 },
        concept: {
          title: "Backpressure",
          constraint: "Consumers have finite completion rates.",
          pattern: "Bound queues.",
          tradeoff: "Shedding disappoints refused requests.",
          whenToUse: ["Use it when producers outrun consumers."],
          analogy: "A kitchen ticket rail.",
          summary: "Keep producers from outrunning consumers.",
        },
      },
    }, allowed));
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ reply: "The wait follows the queue." });
    const payload = calls[0]?.messages.map((message) => message.content).join("\n") ?? "";
    expect(payload).toContain("at most 90 words");
    expect(payload).toContain("Use only the numbers provided");
    expect(payload).not.toContain("You are a tutor sitting with the candidate's current architecture.");
  });

  it("replaces a lesson reply whose number is not in the validated facts", async () => {
    const { handler } = setup({ reply: "The longest wait is 99 s." });
    const response = await handler(post({
      message: "Why is the wait like this?",
      context: {
        kind: "lesson",
        step: "fix",
        facts: { arrivalsPerSecond: 400, finishedCapacityPerSecond: 120, longestWait: "2 s" },
        concept: {
          title: "Backpressure",
          constraint: "Consumers have finite completion rates.",
          pattern: "Bound queues.",
          tradeoff: "Shedding disappoints refused requests.",
          whenToUse: ["Use it when producers outrun consumers."],
          analogy: "A kitchen ticket rail.",
          summary: "Keep producers from outrunning consumers.",
        },
      },
    }, allowed));
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ reply: "The model didn't answer. Try again, or pick a question below." });
  });

  it("refuses a malformed lesson context and does not call the provider", async () => {
    const { handler, calls } = setup();
    const response = await handler(post({
      message: "Why?",
      context: { kind: "lesson", step: "fix", draft: "my explanation" },
    }, allowed));
    expect(response.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("refuses a Predict lesson request and does not call the provider", async () => {
    const { handler, calls } = setup();
    const response = await handler(post({
      message: "What happens?",
      context: {
        kind: "lesson",
        step: "predict",
        facts: { arrivalsPerSecond: 400 },
        concept: {
          title: "Backpressure",
          constraint: "Consumers have finite completion rates.",
          pattern: "Bound queues.",
          tradeoff: "Shedding disappoints refused requests.",
          whenToUse: ["Use it when producers outrun consumers."],
          analogy: "A kitchen ticket rail.",
          summary: "Keep producers from outrunning consumers.",
        },
      },
    }, allowed));
    expect(response.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("keeps Companion requests on the existing tutor prompt", async () => {
    const { handler, calls } = setup();
    const response = await handler(post({ message: "Does this make sense?", context: { mode: "tutor" } }, allowed));
    expect(response.status).toBe(200);
    const payload = calls[0]?.messages.map((message) => message.content).join("\n") ?? "";
    expect(payload).toContain("You are a tutor sitting with the candidate's current architecture.");
    expect(payload).not.toContain("at most 90 words");
  });

  const gradeIdeas = [
    { id: "no-answer", text: "No answer doesn’t mean it failed. It means you don’t know." },
    { id: "same-key", text: "Every retry carries the same key, so the repeat is recognized." },
    { id: "save-first", text: "The key is saved before the action, so a crash can’t lose it." },
  ];
  const gradeBody = {
    message: "A timeout means we do not know whether the charge happened, so a retry needs the same key.",
    context: {
      kind: "explain-grade",
      question: "A teammate says the queue never loses a job. What do you tell them?",
      ideas: gradeIdeas,
    },
  };

  it("returns a structured Explain grade and sends only grading inputs", async () => {
    const { handler, calls } = setup({
      reply: JSON.stringify({
        covered: ["no-answer", "same-key"],
        missed: ["save-first"],
        note: "The shared retry key is there, but saving it first is missing.",
      }),
    });
    const response = await handler(post(gradeBody, allowed));
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      grade: {
        covered: ["no-answer", "same-key"],
        missed: ["save-first"],
        note: "The shared retry key is there, but saving it first is missing.",
      },
    });
    const payload = calls[0]?.messages.map((message) => message.content).join("\n") ?? "";
    expect(payload).toContain(gradeBody.context.question);
    expect(payload).toContain(gradeBody.message);
    expect(payload).toContain("no-answer");
    expect(payload).not.toContain("You are a tutor sitting with the candidate's current architecture.");
    expect(payload).not.toContain("at most 90 words");
    expect(payload).not.toContain("hiddenTests");
  });

  it("falls back when an Explain grade reply uses unknown idea ids", async () => {
    const { handler } = setup({
      reply: JSON.stringify({ covered: ["invented"], missed: ["no-answer"], note: "Nice writing." }),
    });
    const response = await handler(post(gradeBody, allowed));
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ unavailable: true });
  });

  it("refuses an Explain grade during a locked interview and does not call the provider", async () => {
    const { handler, calls } = setup();
    const response = await handler(post({
      ...gradeBody,
      context: { ...gradeBody.context, interviewLocked: true },
    }, allowed));
    expect(response.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("does not grade an Explain answer when the model is off", async () => {
    const { handler, calls } = setup({ model: false });
    const response = await handler(post(gradeBody, allowed));
    expect(response.status).toBe(503);
    expect(calls).toHaveLength(0);
  });
});
