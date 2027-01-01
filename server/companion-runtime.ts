import { authenticateCompanionRequest, authorizeCompanionPrincipal } from "./companion-auth.ts";
import {
  createCompanionHandler,
  createMemoryUsage,
  type CompanionRequest,
  type CompanionResponse,
} from "./companion-handler.ts";
import { companionLimitsFromEnv } from "./companion-limits.ts";
import { configuredCompanionModel, configuredLessonGradeModel } from "./companion-model.ts";
import { createLessonGradeHandler } from "./lesson-grade-handler.ts";

const usage = createMemoryUsage();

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
  });
}

export async function handleCompanionHttp(request: CompanionRequest): Promise<CompanionResponse> {
  const url = request.url.split("?")[0] ?? "";
  if (url.startsWith("/api/lesson-grade")) return lessonGradeHandler()(request);
  return companionHandler()(request);
}
