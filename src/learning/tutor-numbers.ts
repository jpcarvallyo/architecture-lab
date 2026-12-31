export const MODEL_MISS = "The model didn't answer. Try again, or pick a question below.";

function numberTokens(text: string): string[] {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((token) => token.replace(/,/g, ""));
}

/** A model reply may use only numbers already present in the validated facts. */
export function modelReplyUsesOnlyFacts(reply: string, facts: unknown): boolean {
  const allowed = new Set(numberTokens(JSON.stringify(facts)));
  return numberTokens(reply).every((token) => allowed.has(token));
}

/** Replace a model reply that uses a number absent from the validated facts. */
export function lessonModelReply(reply: string, facts: unknown, concept: unknown): string {
  if (!modelReplyUsesOnlyFacts(reply, { facts, concept })) return MODEL_MISS;
  return reply;
}
