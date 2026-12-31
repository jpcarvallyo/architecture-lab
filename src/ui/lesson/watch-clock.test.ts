import { afterEach, describe, expect, it } from "vitest";
import { startWatchClock, watchSecondAt, type WatchClock } from "./watch-clock";

function fakeClock() {
  let now = 0;
  let nextId = 1;
  const pending = new Map<number, (time: number) => void>();
  const clock: WatchClock = {
    now: () => now,
    request: (callback) => {
      const id = nextId;
      nextId += 1;
      pending.set(id, callback);
      return id;
    },
    cancel: (id) => {
      pending.delete(id);
    },
  };
  return {
    clock,
    pendingCount: () => pending.size,
    advance(ms: number) {
      now += ms;
      const due = [...pending.entries()];
      pending.clear();
      for (const [, callback] of due) callback(now);
    },
  };
}

describe("watch clock", () => {
  const stops: Array<() => void> = [];

  afterEach(() => {
    for (const stop of stops) stop();
    stops.length = 0;
  });

  it("maps four real seconds onto the simulated minute", () => {
    expect(watchSecondAt(0)).toBe(0);
    expect(watchSecondAt(2000)).toBe(30);
    expect(watchSecondAt(4000)).toBe(60);
    expect(watchSecondAt(5000)).toBe(60);
  });

  it("stops playback and ignores a later frame", () => {
    const fake = fakeClock();
    const seconds: number[] = [];
    const stop = startWatchClock((second) => seconds.push(second), () => seconds.push(99), fake.clock);
    stops.push(stop);
    fake.advance(1000);
    expect(seconds).toEqual([15]);
    stop();
    fake.advance(3000);
    expect(seconds).toEqual([15]);
    expect(fake.pendingCount()).toBe(0);
  });

  it("never runs two Watch timers at once", () => {
    const fake = fakeClock();
    const first: number[] = [];
    const second: number[] = [];
    stops.push(startWatchClock((value) => first.push(value), () => first.push(99), fake.clock));
    stops.push(startWatchClock((value) => second.push(value), () => second.push(99), fake.clock));
    expect(fake.pendingCount()).toBe(1);
    fake.advance(1000);
    expect(first).toEqual([]);
    expect(second).toEqual([15]);
    fake.advance(3000);
    expect(second).toEqual([15, 60, 99]);
    expect(first).toEqual([]);
  });
});
