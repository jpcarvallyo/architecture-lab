import { describe, expect, it } from "vitest";
import { CONCEPTS, conceptById, relatedConcepts } from "./library";
import { conceptPagesOpen } from "./access";
import { CONCEPT_VISUAL_IDS } from "./visual-ids";

const EXPECTED_IDS = [
  "backpressure",
  "idempotency",
  "consistency",
  "availability",
  "sharding",
  "replication",
  "caching",
  "isolation",
  "observability",
  "durable-execution",
  "context-management",
  "semantic-retrieval",
  "tool-authorization",
  "evaluation-loops",
  "react-rendering",
  "state-subscriptions",
  "streaming",
  "browser-performance",
] as const;

const TRACKS = new Set(["distributed", "agentic", "frontend"]);

describe("concept library pages", () => {
  it("keeps the existing interview concepts in library order", () => {
    expect(CONCEPTS.map((concept) => concept.id)).toEqual([...EXPECTED_IDS]);
  });

  it("gives every concept a complete handbook page", () => {
    expect(CONCEPTS).toHaveLength(EXPECTED_IDS.length);
    for (const concept of CONCEPTS) {
      expect(TRACKS.has(concept.track), `${concept.id} track`).toBe(true);
      expect(concept.summary.length, `${concept.id} summary`).toBeGreaterThan(40);
      expect(concept.explanation.length, `${concept.id} explanation paragraphs`).toBeGreaterThanOrEqual(3);
      expect(concept.explanation.join(" ").length, `${concept.id} explanation length`).toBeGreaterThan(520);
      expect(concept.analogy.length, `${concept.id} analogy`).toBeGreaterThan(90);
      expect(concept.visualCaption.length, `${concept.id} visual caption`).toBeGreaterThan(24);
      expect(concept.whenToUse.length, `${concept.id} when to use`).toBeGreaterThanOrEqual(2);
      expect(concept.tradeoffs.benefits.length, `${concept.id} benefits`).toBeGreaterThanOrEqual(2);
      expect(concept.tradeoffs.limitations.length, `${concept.id} limitations`).toBeGreaterThanOrEqual(2);
      expect(concept.tradeoffs.failureModes.length, `${concept.id} failure modes`).toBeGreaterThanOrEqual(2);
      expect(concept.tradeoffs.alternatives.length, `${concept.id} alternatives`).toBeGreaterThanOrEqual(2);
      expect(concept.example.length, `${concept.id} example`).toBeGreaterThan(120);
      expect(concept.interviewTakeaway.length, `${concept.id} takeaway`).toBeGreaterThanOrEqual(2);
      expect(concept.interviewTakeaway.join(" ").length, `${concept.id} takeaway length`).toBeGreaterThan(180);
      expect(concept.related.length, `${concept.id} related`).toBeGreaterThanOrEqual(2);
      expect(CONCEPT_VISUAL_IDS, `${concept.id} visual`).toContain(concept.id);
      expect(concept.constraint.length).toBeGreaterThan(10);
      expect(concept.pattern.length).toBeGreaterThan(10);
      expect(concept.tradeoff.length).toBeGreaterThan(10);
    }
    expect([...CONCEPT_VISUAL_IDS].sort()).toEqual([...EXPECTED_IDS].sort());
    expect(new Set(CONCEPTS.map((concept) => concept.track))).toEqual(TRACKS);
  });

  it("links related concepts to real library entries and never to itself", () => {
    for (const concept of CONCEPTS) {
      const related = relatedConcepts(concept);
      expect(related).toHaveLength(concept.related.length);
      for (const id of concept.related) {
        expect(id).not.toBe(concept.id);
        expect(conceptById(id), `${concept.id} -> ${id}`).toBeDefined();
      }
    }
  });

  it("looks up a known concept and rejects an unknown id", () => {
    expect(conceptById("backpressure")?.title).toBe("Backpressure");
    expect(conceptById("browser-performance")?.title).toBe("Browser performance");
    expect(conceptById("not-a-concept")).toBeUndefined();
  });

  it("closes handbook pages while a formal interview is locked", () => {
    expect(conceptPagesOpen(true, false)).toBe(false);
    expect(conceptPagesOpen(true, true)).toBe(true);
    expect(conceptPagesOpen(false, false)).toBe(true);
  });
});
