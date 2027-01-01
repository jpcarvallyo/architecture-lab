import type { Concept } from "../concepts/library";
import type { ConceptDrill } from "./concept-drills";
import { questionFor } from "./concept-questions";
import type { LessonStep } from "./progress";

export interface DrillTutorScreen {
  concept: Concept;
  drill: ConceptDrill;
  step: LessonStep;
  predictPick: number | null;
  revealedWatchSteps: number;
  triedFixes: number[];
  ideasChecked: boolean;
  tickedIdeas: string[];
  explanationLength: number;
  applyPicks: number[];
}

const STEP_QUESTIONS: Record<LessonStep, Array<{ id: string; text: string }>> = {
  predict: [{ id: "asking", text: "What is this question asking?" }],
  watch: [{ id: "next", text: "What should I look at next?" }],
  fix: [{ id: "compare", text: "How should I compare these choices?" }],
  explain: [{ id: "start", text: "Give me a place to start" }],
  apply: [{ id: "choose", text: "How do I choose?" }],
};

export function drillTutorQuestions(screen: DrillTutorScreen): Array<{ id: string; text: string }> {
  if (screen.step === "apply" && applyPickedRight(screen)) {
    return [{ id: "choose", text: "Why is that the right one?" }];
  }
  return STEP_QUESTIONS[screen.step];
}

export function describeDrillScreen(screen: DrillTutorScreen): string {
  return `${screen.concept.title}, ${screen.step}`;
}

export function drillTutorStamp(screen: DrillTutorScreen): string {
  return `During ${screen.step[0]!.toUpperCase()}${screen.step.slice(1)}`;
}

/** Text already on screen. Hidden answers stay out. */
export function visibleDrillText(screen: DrillTutorScreen): string[] {
  const lines = [screen.concept.title, questionFor(screen.concept.id) ?? ""];
  if (screen.step === "predict") {
    lines.push(screen.drill.predict.setup, screen.drill.predict.ask);
    for (const option of screen.drill.predict.options) lines.push(option.text);
    if (screen.predictPick !== null) {
      const picked = screen.drill.predict.options[screen.predictPick];
      if (picked) lines.push(picked.reply);
    }
    return lines.filter(Boolean);
  }
  if (screen.step === "watch") {
    lines.push(screen.drill.predict.setup);
    const shown = Math.max(1, screen.revealedWatchSteps);
    lines.push(...screen.drill.watch.steps.slice(0, shown));
    if (shown >= screen.drill.watch.steps.length) lines.push(screen.drill.watch.why);
    return lines.filter(Boolean);
  }
  if (screen.step === "fix") {
    lines.push(screen.drill.fix.goal);
    for (const [index, choice] of screen.drill.fix.choices.entries()) {
      lines.push(choice.text);
      if (screen.triedFixes.includes(index)) {
        lines.push(choice.works ? "Works." : "Doesn't work.", choice.happens);
        if (choice.cost) lines.push(`What it costs: ${choice.cost}`);
      }
    }
    return lines.filter(Boolean);
  }
  if (screen.step === "explain") {
    lines.push(screen.drill.explain.heading);
    if (screen.ideasChecked) {
      for (const idea of screen.drill.explain.ideas) lines.push(idea.text);
    }
    return lines.filter(Boolean);
  }
  lines.push(screen.drill.apply.setup, screen.drill.apply.question);
  for (const option of screen.drill.apply.options) lines.push(option.text);
  for (const index of screen.applyPicks) {
    const option = screen.drill.apply.options[index];
    if (option) lines.push(option.reply);
  }
  return lines.filter(Boolean);
}

export function answerDrillTutor(question: string, screen: DrillTutorScreen): string | null {
  const matched = drillTutorQuestions(screen).find((item) => item.text.toLowerCase() === question.trim().toLowerCase());
  if (!matched) return null;
  if (matched.id === "asking") return screen.drill.predict.ask;
  if (matched.id === "next") {
    if (screen.revealedWatchSteps >= screen.drill.watch.steps.length) return screen.drill.watch.why;
    return "Read the last line on the right, then say what you think happens next before you reveal it.";
  }
  if (matched.id === "compare") return "Try a choice and read what happens, and what it costs, before you decide.";
  if (matched.id === "start") return screen.drill.explain.heading;
  if (matched.id === "choose" && applyPickedRight(screen)) {
    const right = screen.drill.apply.options.find((option) => option.correct);
    return right?.reply ?? "Use the reply under the choice you picked.";
  }
  return "Read the new situation, then pick the choice that uses the same idea.";
}

export function drillModelConcept(title: string) {
  return {
    title,
    constraint: "",
    pattern: "",
    tradeoff: "",
    whenToUse: [] as string[],
    analogy: "",
    summary: "",
  };
}

function applyPickedRight(screen: DrillTutorScreen): boolean {
  return screen.drill.apply.options.some((option, index) => option.correct && screen.applyPicks.includes(index));
}
