import { timingSafeEqual } from "node:crypto";
import type { CompanionAuth, CompanionPrincipal, CompanionRequest } from "./companion-handler.ts";

function bearer(request: CompanionRequest): string {
  const header = Object.entries(request.headers).find(([key]) => key.toLowerCase() === "authorization")?.[1] ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
}

function matches(expected: string, presented: string): boolean {
  const left = Buffer.from(expected);
  const right = Buffer.from(presented);
  if (left.length === 0 || left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function authenticateCompanionRequest(request: CompanionRequest): CompanionAuth {
  const expected = process.env.COMPANION_ACCESS_TOKEN ?? "";
  if (!expected || !matches(expected, bearer(request))) {
    return { ok: false, status: 401, error: "Authentication required." };
  }
  return { ok: true, principal: { id: "companion-operator" } };
}

export function authorizeCompanionPrincipal(principal: CompanionPrincipal): boolean {
  if (process.env.COMPANION_PROVIDER_CALLS !== "authorized") return false;
  const allowed = (process.env.COMPANION_ALLOWED_SUBJECTS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return allowed.includes(principal.id);
}
