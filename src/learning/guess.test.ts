import { describe, expect, it } from "vitest";
import { GUESS_COUNT, hasGuess, paintGuess, shapeGuess } from "./guess";

describe("guess drawing", () => {
  it("stores 61 values and treats a complete stroke as a guess", () => {
    const guess = shapeGuess("low");
    expect(guess).toHaveLength(GUESS_COUNT);
    expect(hasGuess(guess)).toBe(true);
    expect(hasGuess(null)).toBe(false);
  });

  it("makes the three shapes match the specified levels", () => {
    expect(shapeGuess("low").every((value) => value === 4)).toBe(true);
    expect(shapeGuess("level")[60]).toBeCloseTo(40, 0);
    expect(shapeGuess("climb")[60]).toBe(60);
  });

  it("fills between samples and carries the first stroke to the right edge", () => {
    const guess = paintGuess(null, [
      { second: 0, wait: 0 },
      { second: 10, wait: 20 },
    ], true);
    expect(guess[0]).toBe(0);
    expect(guess[5]).toBe(10);
    expect(guess[10]).toBe(20);
    expect(guess[60]).toBe(20);
  });

  it("lets a later stroke edit only the seconds it passes over", () => {
    const first = paintGuess(null, [
      { second: 0, wait: 10 },
      { second: 60, wait: 10 },
    ], true);
    const edited = paintGuess(first, [
      { second: 20, wait: 40 },
      { second: 30, wait: 40 },
    ], false);
    expect(edited[10]).toBe(10);
    expect(edited[20]).toBe(40);
    expect(edited[30]).toBe(40);
    expect(edited[40]).toBe(10);
  });
});
