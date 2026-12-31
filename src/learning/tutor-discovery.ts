import { solutionFor, type QueueSettings, type Solution } from "./queue-model";

export function discoveryAfterChange(input: {
  settings: QueueSettings;
  alreadyFound: { limit: boolean; workers: boolean };
  assisted: ReadonlySet<Solution>;
  source: "learner" | "tutor";
}): { award: Solution | null; assisted: Set<Solution> } {
  const assisted = new Set(input.assisted);
  const solution = solutionFor(input.settings);
  if (!solution) return { award: null, assisted };
  if (input.source === "tutor") {
    if (!input.alreadyFound[solution]) assisted.add(solution);
    return { award: null, assisted };
  }
  if (input.alreadyFound[solution] || assisted.has(solution)) return { award: null, assisted };
  return { award: solution, assisted };
}
