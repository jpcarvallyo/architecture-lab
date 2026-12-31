import { describe, expect, it } from "vitest";
import { arrivingNote, finishedPerSecond } from "./lab-display";
import { runQueue, START } from "./queue-model";

describe("lab display rates", () => {
  it("shows jobs actually finished at the end of the run, not worker capacity", () => {
    const idleCapacity = runQueue({ ...START, workers: 12 });
    expect(idleCapacity.capacity).toBe(480);
    expect(finishedPerSecond(idleCapacity, 60)).toBe(400);

    const saturated = runQueue(START);
    expect(finishedPerSecond(saturated, 60)).toBe(120);
  });

  it("counts finished jobs at the end of burst traffic", () => {
    const burst = runQueue({ ...START, traffic: "burst" });
    expect(burst.capacity).toBe(120);
    expect(finishedPerSecond(burst, 60)).toBe(60);

    const burstIdle = runQueue({ ...START, workers: 12, traffic: "burst" });
    expect(finishedPerSecond(burstIdle, 60)).toBe(60);
  });

  it("says with retries only when refused jobs are coming back", () => {
    const start = runQueue(START);
    expect(arrivingNote(START, start, 60)).toBe("new jobs");

    const retryNoLimit = { ...START, retry: true };
    expect(arrivingNote(retryNoLimit, runQueue(retryNoLimit), 60)).toBe("new jobs");

    const retryLimit = { ...START, limit: 240, retry: true };
    const retryRun = runQueue(retryLimit);
    expect(retryRun.attempts[60]).toBeGreaterThan(400);
    expect(arrivingNote(retryLimit, retryRun, 60)).toBe("with retries");
    expect(arrivingNote(retryLimit, retryRun, 0)).toBe("new jobs");
  });
});
