export const GUESS_COUNT = 61;
export const GUESS_MAX_SECONDS = 150;

export type GuessShape = "low" | "level" | "climb";

export interface GuessSample {
  second: number;
  wait: number;
}

export function clampWait(value: number): number {
  return Math.min(GUESS_MAX_SECONDS, Math.max(0, value));
}

export function hasGuess(guess: number[] | null | undefined): guess is number[] {
  return Array.isArray(guess) && guess.length === GUESS_COUNT;
}

export function shapeGuess(shape: GuessShape): number[] {
  return Array.from({ length: GUESS_COUNT }, (_, second) => {
    if (shape === "low") return 4;
    if (shape === "climb") return (second / 60) * 60;
    if (second === 60) return 40;
    return 40 * (1 - Math.exp(-second / 12));
  });
}

function lerp(start: number, end: number, t: number): number {
  return start + (end - start) * t;
}

/** Paint a stroke onto the guess. The first stroke carries its last value to the right edge. */
export function paintGuess(previous: number[] | null, samples: GuessSample[], firstStroke: boolean): number[] {
  const next = hasGuess(previous) ? previous.slice() : Array.from({ length: GUESS_COUNT }, () => 0);
  if (samples.length === 0) return next;

  const points = samples.map((sample) => ({
    second: Math.min(60, Math.max(0, sample.second)),
    wait: clampWait(sample.wait),
  }));

  const write = (second: number, wait: number) => {
    const index = Math.min(60, Math.max(0, Math.round(second)));
    next[index] = clampWait(wait);
  };

  if (points.length === 1) {
    write(points[0].second, points[0].wait);
  }

  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i];
    const to = points[i + 1];
    const start = Math.min(from.second, to.second);
    const end = Math.max(from.second, to.second);
    const span = to.second - from.second;
    for (let second = Math.round(start); second <= Math.round(end); second += 1) {
      const t = span === 0 ? 1 : (second - from.second) / span;
      write(second, lerp(from.wait, to.wait, t));
    }
  }

  if (firstStroke) {
    const last = points[points.length - 1];
    const lastIndex = Math.round(last.second);
    for (let second = lastIndex; second < GUESS_COUNT; second += 1) next[second] = last.wait;
  }

  return next;
}
