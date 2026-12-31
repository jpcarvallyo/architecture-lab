/** Handbook pages are general teaching. A locked interview must not use them as design advice. */
export function conceptPagesOpen(interviewLocked: boolean, reviewUnlocked: boolean): boolean {
  return !(interviewLocked && !reviewUnlocked);
}
