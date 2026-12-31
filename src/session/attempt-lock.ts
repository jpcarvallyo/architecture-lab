import type { InterviewMode } from "../domain/types";

export interface LockableAttempt {
  mode: InterviewMode;
  completedAt: string | null;
  abandonedAt?: string | null;
  interviewLocked?: boolean;
  report?: unknown;
}

export function attemptIsOpen(attempt: LockableAttempt): boolean {
  return !attempt.completedAt && !attempt.abandonedAt;
}

export function formalInterviewLocked(attempt: LockableAttempt): boolean {
  if (!attemptIsOpen(attempt) || attempt.report) return false;
  return Boolean(attempt.interviewLocked ?? attempt.mode === "interview");
}

export function modeSwitchRequiresAbandon(locked: boolean, reviewUnlocked: boolean): boolean {
  return locked && !reviewUnlocked;
}
