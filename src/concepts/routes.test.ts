import { describe, expect, it } from "vitest";
import { conceptPath, parseConceptPath } from "./routes";

describe("concept routes", () => {
  it("parses the library, a concept, and a lesson reference", () => {
    expect(parseConceptPath("/concepts")).toEqual({ kind: "library" });
    expect(parseConceptPath("/concepts/backpressure")).toEqual({ kind: "concept", id: "backpressure", reference: false });
    expect(parseConceptPath("/concepts/backpressure/reference")).toEqual({ kind: "concept", id: "backpressure", reference: true });
    expect(parseConceptPath("/concepts/idempotency")).toEqual({ kind: "concept", id: "idempotency", reference: false });
    expect(parseConceptPath("/concepts/idempotency/reference")).toEqual({ kind: "concept", id: "idempotency", reference: true });
  });

  it("treats unknown ids and unknown extra path parts as the library", () => {
    expect(parseConceptPath("/concepts/not-a-concept")).toEqual({ kind: "library" });
    expect(parseConceptPath("/concepts/idempotency/notes")).toEqual({ kind: "library" });
    expect(parseConceptPath("/progress")).toEqual({ kind: "none" });
    expect(parseConceptPath("/")).toEqual({ kind: "none" });
  });

  it("builds only concept paths", () => {
    expect(conceptPath({ kind: "library" })).toBe("/concepts");
    expect(conceptPath({ kind: "concept", id: "backpressure", reference: false })).toBe("/concepts/backpressure");
    expect(conceptPath({ kind: "concept", id: "backpressure", reference: true })).toBe("/concepts/backpressure/reference");
  });
});
