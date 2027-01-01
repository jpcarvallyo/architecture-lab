import { BACKPRESSURE } from "../learning/backpressure-lesson";
import { CONCEPT_DRILLS } from "../learning/concept-drills";
import { conceptById } from "./library";

const LESSON_IDS = new Set<string>([BACKPRESSURE.conceptId, ...CONCEPT_DRILLS.map((drill) => drill.conceptId)]);

export type ConceptRoute =
  | { kind: "none" }
  | { kind: "library" }
  | { kind: "concept"; id: string; reference: boolean };

export function conceptHasLesson(id: string): boolean {
  return LESSON_IDS.has(id);
}

export function parseConceptPath(pathname: string): ConceptRoute {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] !== "concepts") return { kind: "none" };
  if (parts.length === 1) return { kind: "library" };
  const id = parts[1] ?? "";
  if (!conceptById(id)) return { kind: "library" };
  if (parts.length === 2) return { kind: "concept", id, reference: false };
  if (parts.length === 3 && parts[2] === "reference" && conceptHasLesson(id)) {
    return { kind: "concept", id, reference: true };
  }
  return { kind: "library" };
}

export function conceptPath(route: Exclude<ConceptRoute, { kind: "none" }>): string {
  if (route.kind === "library") return "/concepts";
  return route.reference ? `/concepts/${route.id}/reference` : `/concepts/${route.id}`;
}

export const CONCEPT_ROUTE_EVENT = "concept-route";

export function writePath(path: string, mode: "push" | "replace" = "push"): void {
  if (typeof window === "undefined") return;
  if (window.location.pathname !== path) {
    const method = mode === "push" ? "pushState" : "replaceState";
    window.history[method]({ path }, "", path);
  }
  window.dispatchEvent(new Event(CONCEPT_ROUTE_EVENT));
}

export function openConceptLibrary(): void {
  writePath("/concepts");
}
