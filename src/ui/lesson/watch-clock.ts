export const WATCH_PLAY_MS = 4000;
export const WATCH_END_SECOND = 60;

export interface WatchClock {
  now: () => number;
  request: (callback: (now: number) => void) => number;
  cancel: (id: number) => void;
}

const browserClock: WatchClock = {
  now: () => performance.now(),
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

let stopActive: (() => void) | null = null;

export function watchSecondAt(elapsedMs: number): number {
  return Math.min(WATCH_END_SECOND, (elapsedMs / WATCH_PLAY_MS) * WATCH_END_SECOND);
}

/** Starts the only Watch playback. A new start stops any playback already running. */
export function startWatchClock(
  onSecond: (second: number) => void,
  onDone: () => void,
  clock: WatchClock = browserClock,
): () => void {
  stopActive?.();

  const started = clock.now();
  let frame = 0;
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clock.cancel(frame);
    if (stopActive === stop) stopActive = null;
  };

  const tick = (now: number) => {
    if (stopped) return;
    const second = watchSecondAt(now - started);
    onSecond(second);
    if (second >= WATCH_END_SECOND) {
      stop();
      onDone();
      return;
    }
    frame = clock.request(tick);
  };

  stopActive = stop;
  frame = clock.request(tick);
  return stop;
}
