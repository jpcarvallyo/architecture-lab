import { authenticateCompanionRequest, authorizeCompanionPrincipal } from "./companion-auth.ts";
import {
  createCompanionHandler,
  createMemoryUsage,
  type CompanionRequest,
  type CompanionResponse,
} from "./companion-handler.ts";
import { companionLimitsFromEnv } from "./companion-limits.ts";
import { configuredCompanionModel, configuredLessonGradeModel } from "./companion-model.ts";
import { bindIsLoopback } from "./lesson-explain.ts";
import { createLessonGradeHandler } from "./lesson-grade-handler.ts";

const usage = createMemoryUsage();
let bindHost: string | boolean | undefined = process.env.COMPANION_HOST || "127.0.0.1";

export function setCompanionBindHost(host: string | boolean | undefined) {
  bindHost = host;
}

export function companionHandler() {
  return createCompanionHandler({
    model: configuredCompanionModel(),
    limits: companionLimitsFromEnv(),
    usage,
    now: () => Date.now(),
    authenticate: async (request) => authenticateCompanionRequest(request),
    authorize: authorizeCompanionPrincipal,
  });
}

export function lessonGradeHandler() {
  return createLessonGradeHandler({
    model: configuredLessonGradeModel(),
    limits: companionLimitsFromEnv(),
    usage,
    now: () => Date.now(),
    providerCallsAuthorized: process.env.COMPANION_PROVIDER_CALLS === "authorized",
    loopback: bindIsLoopback(bindHost),
    authenticate: async (request) => authenticateCompanionRequest(request),
  });
}

export async function handleCompanionHttp(request: CompanionRequest): Promise<CompanionResponse> {
  const url = request.url.split("?")[0] ?? "";
  if (url.startsWith("/api/lesson-grade")) return lessonGradeHandler()(request);
  return companionHandler()(request);
}
