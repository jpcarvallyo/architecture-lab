import { afterEach, describe, expect, it } from "vitest";
import type { AttemptRecord } from "./db";
import {
  enqueueAttemptWrite,
  flushPersistence,
  holdPersistenceWrites,
  releasePersistenceWrites,
  resetPersistenceForTests,
  type AttemptWriter,
} from "./attempt-persistence";

function record(id: string, revision: number, abandonedAt: string | null = null): AttemptRecord {
  return {
    id,
    scenarioId: "document-processing",
    mode: "interview",
    startedAt: "2026-12-30T00:00:00.000Z",
    updatedAt: `2026-12-30T00:00:0${revision}.000Z`,
    architecture: { id: `arch-${id}`, revision, nodes: [], edges: [], groups: [] },
    revisions: [],
    conversation: [],
    activity: [{ id: `activity-${id}-${revision}`, revision, source: "candidate", kind: "mutation", summary: "What changed", lines: [], grouped: false, newNodeIds: [], changedNodeIds: [] }],
    results: [],
    justification: null,
    report: null,
    userMutations: revision,
    assistantMutations: 0,
    completedAt: null,
    bestScore: null,
    interviewLocked: true,
    abandonedAt,
    forkedFromAttemptId: null,
    assistance: "independent",
  };
}

function memoryWriter(): AttemptWriter & { records: Map<string, AttemptRecord> } {
  const records = new Map<string, AttemptRecord>();
  return {
    records,
    async load(id) {
      return records.get(id);
    },
    async save(next) {
      records.set(next.id, next);
    },
  };
}

afterEach(() => {
  releasePersistenceWrites();
  resetPersistenceForTests();
});

describe("attempt-bound persistence", () => {
  it("keeps a later mutation for the held attempt after another attempt is written", async () => {
    const writer = memoryWriter();
    holdPersistenceWrites("attempt-a");
    const first = enqueueAttemptWrite(record("attempt-a", 1), writer);
    const second = enqueueAttemptWrite(record("attempt-a", 2), writer);
    await enqueueAttemptWrite(record("attempt-b", 1), writer);
    expect(writer.records.get("attempt-a")).toBeUndefined();
    expect(writer.records.get("attempt-b")?.architecture.revision).toBe(1);
    releasePersistenceWrites();
    await Promise.all([first, second]);
    await flushPersistence();
    expect(writer.records.get("attempt-a")?.architecture.revision).toBe(2);
    expect(writer.records.get("attempt-a")?.activity?.[0]?.id).toBe("activity-attempt-a-2");
    expect(writer.records.get("attempt-b")?.id).toBe("attempt-b");
  });

  it("does not let a stale write clear an abandonment marker", async () => {
    const writer = memoryWriter();
    await enqueueAttemptWrite(record("attempt-a", 1), writer);
    holdPersistenceWrites("attempt-a");
    const stale = enqueueAttemptWrite(record("attempt-a", 2), writer);
    const abandoned = enqueueAttemptWrite(record("attempt-a", 2, "2026-12-30T01:00:00.000Z"), writer);
    releasePersistenceWrites();
    await Promise.all([stale, abandoned]);
    await enqueueAttemptWrite(record("attempt-a", 3), writer);
    expect(writer.records.get("attempt-a")?.abandonedAt).toBe("2026-12-30T01:00:00.000Z");
    expect(writer.records.get("attempt-a")?.interviewLocked).toBe(true);
  });
});
