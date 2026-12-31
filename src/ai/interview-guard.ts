const LEAK_PATTERNS = [
  /\brecommend(?:ation|ed|s)?\b/i,
  /\byou should (?:add|use|put|introduce|replace)\b/i,
  /\bi would (?:add|use|put|recommend)\b/i,
  /\bthe correct (?:design|architecture|placement)\b/i,
  /\badd (?:a |an )?(?:queue|cache|standby|worker|gateway)\b/i,
  /\bhidden tests?\b/i,
  /\bgrading criteria\b/i,
  /\bto fix (?:this|the) (?:failure|test|simulation)\b/i,
];

export const INTERVIEW_SAFE_REPLY =
  "Interview mode can clarify the prompt and ask how your choice meets it. It will not confirm a design or name a fix. What requirement is this part of the design supposed to satisfy, and what evidence would show that?";

export function interviewReplyLeaksSolution(reply: string): boolean {
  return LEAK_PATTERNS.some((pattern) => pattern.test(reply));
}

export function sanitizeInterviewReply(reply: string, fallback: string): string {
  return interviewReplyLeaksSolution(reply) ? fallback : reply;
}
