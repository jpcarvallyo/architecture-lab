/** Teaching model for the backpressure lesson. Not the simulation engine: do not merge the two. */
export interface QueueSettings {
  workers: number;
  /** null means the queue takes everything. */
  limit: number | null;
  traffic: "steady" | "burst";
  retry: boolean;
}

export interface QueueRun {
  /** Jobs finished per second. */
  capacity: number;
  /** Seconds a new job waits, at 0 to 60 s (61 values). */
  waits: number[];
  /** Jobs waiting at each second (61 values). */
  waiting: number[];
  /** Attempts arriving per second, retries included (61 values). */
  attempts: number[];
  /** Jobs refused per second (61 values). */
  refused: number[];
  longestWait: number;
}

export const SECONDS = 60;
export const ARRIVALS = 400;
export const QUIET_ARRIVALS = 60;
export const BURST_SECONDS = 10;
export const JOBS_PER_WORKER = 40;
export const GOAL_SECONDS = 2;
export const LIMITS: Array<number | null> = [null, 120, 240, 480, 960];
export const START: QueueSettings = { workers: 3, limit: null, traffic: "steady", retry: false };

export function runQueue(settings: QueueSettings): QueueRun {
  const capacity = settings.workers * JOBS_PER_WORKER;
  const waits = [0];
  const waiting = [0];
  const refused = [0];
  const attempts: number[] = [];
  let queue = 0;
  let retries = [0, 0, 0];
  for (let second = 0; second < SECONDS; second += 1) {
    const fresh = settings.traffic === "burst" && second >= BURST_SECONDS ? QUIET_ARRIVALS : ARRIVALS;
    const arriving = fresh + (settings.retry ? retries[0] + retries[1] + retries[2] : 0);
    const room = settings.limit === null ? Number.POSITIVE_INFINITY : Math.max(0, settings.limit - queue + capacity);
    const accepted = Math.min(arriving, room);
    const turnedAway = arriving - accepted;
    const share = arriving > 0 ? turnedAway / arriving : 0;
    if (settings.retry) retries = [fresh * share, retries[0] * share, retries[1] * share];
    queue = Math.max(0, queue + accepted - capacity);
    attempts.push(arriving);
    waiting.push(queue);
    waits.push(queue / capacity);
    refused.push(turnedAway);
  }
  attempts.push(attempts[attempts.length - 1]);
  return { capacity, waits, waiting, attempts, refused, longestWait: Math.max(...waits) };
}

export type Solution = "limit" | "workers";

/** Which of the two fixes these settings show, if any. Only steady traffic counts. */
export function solutionFor(settings: QueueSettings): Solution | null {
  if (settings.traffic !== "steady" || runQueue(settings).longestWait > GOAL_SECONDS + 0.01) return null;
  if (settings.limit === null) return "workers";
  return settings.workers * JOBS_PER_WORKER < ARRIVALS ? "limit" : null;
}

export function formatWait(seconds: number): string {
  if (seconds < 10) return `${Math.round(seconds * 10) / 10} s`;
  const whole = Math.round(seconds);
  if (whole < 60) return `${whole} s`;
  const rest = whole % 60;
  return `${Math.floor(whole / 60)} min${rest ? ` ${rest} s` : ""}`;
}

/** The one line under the controls that says what the current settings mean. */
export function explainRun(settings: QueueSettings): string {
  const run = runQueue(settings);
  const { capacity } = run;
  const { limit } = settings;
  const turnedAway = Math.round(run.refused[SECONDS]);
  const count = (value: number) => Math.round(value).toLocaleString("en-US");
  let text: string;
  if (settings.traffic === "burst" && limit === null) {
    text = run.longestWait < 0.1
      ? "The workers keep up even with the burst, so the queue never fills."
      : `A burst is what queues are for. It peaks at ${formatWait(run.longestWait)}, then drains once arrivals drop below ${capacity}/s.`;
    if (capacity <= QUIET_ARRIVALS) text = `The burst ends, but ${capacity}/s can’t drain the queue while ${QUIET_ARRIVALS}/s still arrive.`;
  } else if (settings.traffic === "burst" && limit !== null) {
    const refusedAny = run.refused.some((value) => value > 0);
    if (!refusedAny) text = "The queue absorbs the whole burst without refusing anyone.";
    else if (run.longestWait <= GOAL_SECONDS + 0.01) text = `The limit holds the wait to ${formatWait(run.longestWait)}, but turns away part of a burst that an unlimited queue would have finished later.`;
    else text = `The limit is looser than the goal. ${limit} waiting at ${capacity}/s is ${formatWait(limit / capacity)}.`;
  } else if (capacity >= ARRIVALS) {
    text = `${settings.workers} workers finish ${capacity}/s, so nothing waits. On a quiet day at ${QUIET_ARRIVALS}/s, ${Math.round((1 - QUIET_ARRIVALS / capacity) * 100)}% of them sit idle.`;
  } else if (limit === null) {
    text = `Each second, ${ARRIVALS - capacity} more jobs join than leave. With no limit, the wait keeps climbing for as long as the traffic lasts.`;
  } else {
    text = `${limit} waiting ÷ ${capacity} finished per second = ${formatWait(limit / capacity)}. The limit sets the wait. `;
    text += limit / capacity > GOAL_SECONDS + 0.01 ? "A bigger queue is a longer wait." : `${count(turnedAway)}/s are refused, and find out straight away.`;
  }
  if (settings.retry && turnedAway > 0) text += ` Refused jobs come back, so ${ARRIVALS} new jobs a second became ${count(run.attempts[SECONDS])} attempts.`;
  return text;
}
