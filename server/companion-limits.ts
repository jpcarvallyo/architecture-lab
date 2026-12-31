import type { CompanionLimits } from "./companion-handler.ts";

function positive(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export function companionLimitsFromEnv(): CompanionLimits {
  return {
    maxBodyBytes: positive("COMPANION_MAX_BODY_BYTES", 32_768),
    rateLimit: positive("COMPANION_RATE_LIMIT", 20),
    rateWindowMs: positive("COMPANION_RATE_WINDOW_MS", 60_000),
    concurrencyPerPrincipal: positive("COMPANION_CONCURRENCY", 1),
    concurrencyGlobal: positive("COMPANION_GLOBAL_CONCURRENCY", 2),
    maxOutputTokens: positive("COMPANION_MAX_OUTPUT_TOKENS", 400),
    timeoutMs: positive("COMPANION_TIMEOUT_MS", 15_000),
    dailyRequestCeiling: positive("COMPANION_DAILY_REQUEST_CEILING", 100),
    dailyTokenCeiling: positive("COMPANION_DAILY_TOKEN_CEILING", 40_000),
  };
}
