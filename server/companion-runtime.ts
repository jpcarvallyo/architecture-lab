import { authenticateCompanionRequest, authorizeCompanionPrincipal } from "./companion-auth.ts";
import {
  createCompanionHandler,
  createMemoryUsage,
  type CompanionRequest,
  type CompanionResponse,
} from "./companion-handler.ts";
import { companionLimitsFromEnv } from "./companion-limits.ts";
import { configuredCompanionModel } from "./companion-model.ts";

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

export async function handleCompanionHttp(request: CompanionRequest): Promise<CompanionResponse> {
  return companionHandler()(request);
}
