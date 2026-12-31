import type { Concept } from "../concepts/library";

export type ConceptQuestionId = "problem" | "cost" | "when" | "example";

export interface ConceptTutorQuestion {
  id: ConceptQuestionId;
  text: string;
}

export const CONCEPT_TUTOR_QUESTIONS: ConceptTutorQuestion[] = [
  { id: "problem", text: "What problem does this solve?" },
  { id: "cost", text: "What does it cost?" },
  { id: "when", text: "When would I use it?" },
  { id: "example", text: "Give me an everyday example" },
];

export function conceptAnswerFor(id: ConceptQuestionId, concept: Concept): string {
  switch (id) {
    case "problem": return `${concept.constraint} ${concept.pattern}`;
    case "cost": return concept.tradeoff;
    case "when": return concept.whenToUse.join(" ");
    case "example": return concept.analogy;
  }
}

export function matchConceptQuestion(message: string): ConceptQuestionId | null {
  const text = message.trim().toLowerCase();
  return CONCEPT_TUTOR_QUESTIONS.find((question) => question.text.toLowerCase() === text)?.id ?? null;
}
