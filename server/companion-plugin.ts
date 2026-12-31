import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { INTERVIEW_SAFE_REPLY, interviewReplyLeaksSolution } from "../src/ai/interview-guard.js";
import { configuredCompanionModel } from "./companion-model.js";

const INTERVIEW_CAPABILITIES = [
  "clarify-requirements",
  "ask-interview-question",
  "challenge-assumption",
  "mutate-when-directed",
  "run-requested-simulation",
  "report-simulation-evidence",
];

interface CompanionBody {
  message?: string;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
  context?: {
    mode?: string;
    reviewUnlocked?: boolean;
    capabilities?: string[];
    scenario?: Record<string, unknown> | null;
    architecture?: unknown;
    recentDecisions?: string[];
    simulation?: Array<{ testId?: string; visibility?: string }>;
  };
}

function send(response: ServerResponse, status: number, body: unknown) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify(body));
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function sameSite(request: IncomingMessage): boolean {
  const site = request.headers["sec-fetch-site"];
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
  if (interview) {
    delete copy.teachingNotes;
    delete copy.referenceOutline;
  } else if (!interview) {
    delete copy.referenceOutline;
  }
  return copy;
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = request.url ?? "";
  if (url === "/api/companion/status" && request.method === "GET") {
    send(response, 200, { configured: Boolean(configuredCompanionModel()) });
    return;
  }
  if (url !== "/api/companion" || request.method !== "POST") {
    send(response, 404, { error: "Not found" });
    return;
  }
  if (!sameSite(request)) {
    send(response, 403, { error: "Cross-site companion requests are refused." });
    return;
  }
  const model = configuredCompanionModel();
  if (!model) {
    send(response, 503, { error: "Model companion is not configured." });
    return;
  }
  let parsed: CompanionBody;
  try {
    parsed = JSON.parse(await readBody(request)) as CompanionBody;
  } catch {
    send(response, 400, { error: "Companion request was not valid JSON." });
    return;
  }
  const interview = parsed.context?.mode === "interview" && !parsed.context.reviewUnlocked;
  const scenario = publicScenario(parsed.context?.scenario, interview);
  if (!parsed.context?.reviewUnlocked) delete scenario.referenceOutline;
  const simulation = (parsed.context?.simulation ?? []).filter((result) => result.visibility !== "hidden" || parsed.context?.reviewUnlocked);
  const capabilities = interview ? INTERVIEW_CAPABILITIES : (parsed.context?.capabilities ?? []);
  let reply: string;
  try {
    reply = await model.complete([
      { role: "system", content: interview ? interviewPrompt() : tutorPrompt() },
      {
        role: "system",
        content: JSON.stringify({
          capabilities,
          scenario,
          architecture: parsed.context?.architecture ?? null,
          recentDecisions: parsed.context?.recentDecisions ?? [],
          simulation,
        }),
      },
      ...(parsed.history ?? []).slice(-8).map((turn) => ({ role: turn.role, content: turn.text })),
      { role: "user", content: parsed.message ?? "" },
    ]);
  } catch {
    send(response, 502, { error: "The model provider did not return an answer." });
    return;
  }
  if (interview && interviewReplyLeaksSolution(reply)) {
    reply = INTERVIEW_SAFE_REPLY;
  }
  send(response, 200, { reply });
}

export function companionPlugin(): Plugin {
  const attach = (server: { middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void } }) => {
    server.middlewares.use((request, response, next) => {
      if (!request.url?.startsWith("/api/companion")) {
        next();
        return;
      }
      void handle(request, response).catch(() => send(response, 500, { error: "Companion request failed." }));
    });
  };
  return {
    name: "architecture-lab-companion",
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
