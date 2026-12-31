import { describe, expect, it } from "vitest";
import { attemptIsOpen, formalInterviewLocked, modeSwitchRequiresAbandon } from "./attempt-lock";

describe("formal interview lock", () => {
  it("keeps an open interview locked until submit or abandon", () => {
    const open = { mode: "interview" as const, completedAt: null, interviewLocked: true };
    expect(formalInterviewLocked(open)).toBe(true);
    expect(modeSwitchRequiresAbandon(true, false)).toBe(true);
    expect(formalInterviewLocked({ ...open, abandonedAt: "2026-12-30T00:00:00.000Z" })).toBe(false);
    expect(formalInterviewLocked({ ...open, completedAt: "2026-12-30T00:00:00.000Z", report: {} })).toBe(false);
    expect(attemptIsOpen({ mode: "tutor", completedAt: null })).toBe(true);
  });
});
