import { finishedPerSecond } from "./lab-display";
import {
  ARRIVALS,
  GOAL_SECONDS,
  QUIET_ARRIVALS,
  SECONDS,
  formatWait,
  runQueue,
  solutionFor,
  type QueueRun,
  type QueueSettings,
} from "./queue-model";

/** Built-in tutor answers for the backpressure lesson. Every number comes from runQueue. No network. */
export type LessonStep = "predict" | "watch" | "fix" | "explain" | "apply";
export type TutorQuestionId =
  | "why" | "cost" | "hint" | "bigger" | "retry"
  | "level" | "chart" | "climb" | "fill" | "nudge" | "choose";

export interface TutorScreen {
  step: LessonStep;
  /** The lab settings on screen. Predict and Watch always use START. */
  settings: QueueSettings;
  /** Apply only: whether the learner has picked the right choice. */
  pickedRight?: boolean;
  /** Watch only: seconds elapsed. Unfinished Watch must not reveal later outcomes. */
  playhead?: number;
  /** Watch only: the minute has finished, so the full run is on screen. */
  watchDone?: boolean;
}

export interface TutorAnswer {
  text: string;
  /** One question back to the learner. */
  back?: string;
  /** A button that changes the lab. Only ever run on a click. */
  show?: { label: string; settings: Partial<QueueSettings> };
}

export interface TutorQuestion {
  id: TutorQuestionId;
  text: string;
}

const count = (value: number) => Math.round(value).toLocaleString("en-US");
const plural = (workers: number) => `${workers} ${workers === 1 ? "worker" : "workers"}`;
const meetsGoal = (settings: QueueSettings) => runQueue(settings).longestWait <= GOAL_SECONDS + 0.01;
const watchOpen = (screen: TutorScreen) => screen.step === "watch" && !screen.watchDone;

export const OFFLINE_MISS =
  "I can’t answer that one without a model connected. I can explain any of the questions below, using the numbers on your screen.";

export { MODEL_MISS, lessonModelReply, modelReplyUsesOnlyFacts } from "./tutor-numbers";

/** Jobs that left the queue across the minute. Capacity is a rate, not this total. */
export function completedWork(run: QueueRun): number {
  let done = 0;
  for (let second = 0; second < SECONDS; second += 1) {
    const before = run.waiting[second] ?? 0;
    const after = run.waiting[second + 1] ?? 0;
    const accepted = (run.attempts[second] ?? 0) - (run.refused[second + 1] ?? 0);
    done += Math.max(0, before + accepted - after);
  }
  return done;
}

export function refusedAttempts(run: QueueRun): number {
  return run.refused.slice(1).reduce((sum, value) => sum + value, 0);
}

/** "3 workers, limit 240, retries on". */
export function describeSettings(settings: QueueSettings): string {
  return [
    plural(settings.workers),
    settings.limit === null ? "no limit" : `limit ${settings.limit}`,
    ...(settings.traffic === "burst" ? ["10 s burst"] : []),
    ...(settings.retry ? ["retries on"] : []),
  ].join(", ");
}

/** The line under "Tutor" that says what it can see. */
export function describeScreen(screen: TutorScreen): string {
  switch (screen.step) {
    case "predict": return "your guess, before the run";
    case "watch": {
      if (watchOpen(screen)) return `the first minute, at ${Math.floor(screen.playhead ?? 0)} s`;
      return "the first minute, 3 workers, no limit";
    }
    case "fix": return describeSettings(screen.settings);
    case "explain": return "your explanation";
    case "apply": return "the support-ticket agent";
  }
}

/** Stored with each answer, so an old answer still says what it was about. */
export function stampFor(screen: TutorScreen): string {
  if (screen.step === "fix") return `With ${describeSettings(screen.settings)}`;
  if (screen.step === "watch" && watchOpen(screen)) return `During Watch, at ${Math.floor(screen.playhead ?? 0)} s`;
  return `During ${screen.step[0]!.toUpperCase()}${screen.step.slice(1)}`;
}

export function questionsFor(screen: TutorScreen): TutorQuestion[] {
  switch (screen.step) {
    case "predict": return [{ id: "level", text: "Will it level off?" }, { id: "chart", text: "How do I read this chart?" }];
    case "watch":
      return watchOpen(screen)
        ? [{ id: "chart", text: "How do I read this chart?" }, { id: "climb", text: "What is the chart showing so far?" }]
        : [{ id: "climb", text: "Why does it keep climbing?" }, { id: "fill", text: "Why doesn’t the queue fill up?" }];
    case "explain": return [{ id: "nudge", text: "Give me a place to start" }];
    case "apply": return [{ id: "choose", text: screen.pickedRight ? "Why is that the right one?" : "How do I choose?" }];
    case "fix": {
      const ok = meetsGoal(screen.settings);
      return [
        { id: "why", text: screen.settings.traffic === "burst" ? "Why does the wait look like this?" : ok ? "Why did this work?" : "Why isn’t this fixed?" },
        ok ? { id: "cost", text: "What does this fix cost me?" } : { id: "hint", text: "Give me a hint" },
        screen.settings.retry ? { id: "retry", text: "Why do retries add attempts?" } : { id: "bigger", text: "Why not just make the queue bigger?" },
      ];
    }
  }
}

function refusedNoun(settings: QueueSettings): string {
  return settings.retry ? "refused attempts" : "refused jobs";
}

function why(settings: QueueSettings): TutorAnswer {
  const run = runQueue(settings);
  const { capacity } = run;
  const { limit, workers } = settings;
  const finished = finishedPerSecond(run, SECONDS);
  const completed = completedWork(run);
  const solution = solutionFor(settings);

  if (settings.traffic === "burst") {
    const refused = refusedAttempts(run);
    const wait = formatWait(run.longestWait);
    const discoveryNote = meetsGoal(settings) && !solution
      ? " Meeting the wait goal is not the same as finding the lesson’s queue-limit or worker solution."
      : "";
    if (limit !== null && refused === 0) {
      return {
        text: `The rush lasts 10 seconds, then arrivals drop to ${QUIET_ARRIVALS}/s. This limit never filled, so the queue absorbed the burst. The longest wait is ${wait}, and the minute finished ${count(completed)} jobs. Capacity is ${capacity}/s; that is not the same as jobs completed.${discoveryNote}`,
        back: "What would a smaller limit do to the same burst?",
      };
    }
    if (limit !== null) {
      return {
        text: `The rush lasts 10 seconds, then arrivals drop to ${QUIET_ARRIVALS}/s. The longest wait is ${wait}. Across the minute the workers finished ${count(completed)} jobs and turned away ${count(refused)} ${refusedNoun(settings)}. Capacity stayed ${capacity}/s the whole time.${discoveryNote}`,
        ...(meetsGoal(settings) ? { back: "Would a larger queue finish more of this burst, or only stretch the wait?" } : {}),
      };
    }
    if (run.longestWait < 0.1) {
      return { text: `${capacity}/s is enough for the rush itself, so nothing waits. The minute still finished ${count(completed)} jobs, which is the work that arrived, not the capacity number.` };
    }
    if (capacity > QUIET_ARRIVALS) {
      return { text: `The rush lasts 10 seconds, then arrivals drop to ${QUIET_ARRIVALS}/s. The wait peaks at ${wait} and comes back down. The minute finished ${count(completed)} jobs.` };
    }
    return { text: `The rush ends, but ${capacity}/s can’t clear the backlog while ${QUIET_ARRIVALS}/s still arrive. After a minute the longest wait is ${wait}.` };
  }

  if (capacity >= ARRIVALS) {
    const proposed = { ...settings, workers: 9, limit: null };
    const proposedRun = runQueue(proposed);
    const alreadyProposed = settings.workers === 9 && settings.limit === null;
    return {
      text: `You fixed the cause this time. ${ARRIVALS} arrive and ${plural(workers)} can finish ${capacity}/s, so they finish ${count(finished)}/s and a queue never forms. Capacity is ${capacity}/s; completed work follows arrivals.${alreadyProposed ? "" : ` Try would set 9 workers and no limit: longest wait ${formatWait(proposedRun.longestWait)}, ${count(completedWork(proposedRun))} jobs finished.`}`,
      ...(alreadyProposed ? {} : { show: { label: "Show me 9 workers", settings: { workers: 9, limit: null } } }),
    };
  }
  if (limit === null) {
    const gap = ARRIVALS - capacity;
    return {
      text: `Compare the two rates. ${ARRIVALS} jobs arrive every second and ${plural(workers)} ${workers === 1 ? "finishes" : "finish"} ${capacity}. The other ${gap} can only go into the queue, and nothing stops it growing. After a minute ${count(run.waiting[SECONDS]!)} are waiting, so a new job waits ${formatWait(run.longestWait)}. The workers finished ${count(completed)} jobs, which is ${capacity}/s for a minute, not the ${ARRIVALS}/s that arrived.`,
      back: "You can change how fast work leaves, or how much is allowed to wait. What does each one do to that gap?",
    };
  }
  const wait = formatWait(run.longestWait);
  if (meetsGoal(settings)) {
    const refusedNow = run.refused[SECONDS]!;
    const attemptNote = settings.retry
      ? ` At the end of the minute, ${count(refusedNow)} refused attempts arrive each second. Those are retries of work already turned away, not ${count(refusedNow)} new jobs permanently lost.`
      : ` The ${count(refusedNow)} a second you refuse hear “no” right away instead of waiting.`;
    return {
      text: `Nothing got faster. ${ARRIVALS} still arrive and ${capacity} still finish. What changed is the line: with at most ${limit} waiting and ${capacity} leaving each second, nobody you accept waits more than ${wait}.${attemptNote} The minute finished ${count(completed)} jobs.${solution === "limit" ? "" : " Meeting the wait goal is not the same as finding the lesson’s queue-limit or worker solution."}`,
      ...(limit < 960 && !meetsGoal({ ...settings, limit: limit * 2 })
        ? { show: { label: "Show me it breaking again", settings: { limit: limit * 2 } } }
        : {}),
    };
  }
  return {
    text: `The limit is working: the queue stopped growing. It’s just set too high. The line fills to ${limit}, and ${limit} waiting ÷ ${capacity} finished each second is ${wait}. Your goal is ${GOAL_SECONDS} s. The workers still finish ${count(finished)}/s, so a bigger queue did not add capacity.`,
    back: `How many jobs can ${plural(workers)} finish in ${GOAL_SECONDS} seconds?`,
  };
}

function cost(settings: QueueSettings): TutorAnswer {
  const run = runQueue(settings);
  const { capacity } = run;
  const finished = finishedPerSecond(run, SECONDS);
  const completed = completedWork(run);
  if (capacity >= ARRIVALS && settings.traffic === "steady") {
    const idle = Math.round((1 - finished / capacity) * 100);
    return { text: `Idle capacity. On a quiet day ${QUIET_ARRIVALS} jobs a second arrive, and these workers can finish ${capacity}/s. At the end of this minute they finish ${count(finished)}/s, so ${idle}% of capacity is unused. That unused capacity is not a money figure.` };
  }
  const refused = refusedAttempts(run);
  if (refused > 0) {
    const peak = Math.max(...run.refused);
    return {
      text: `The wait stays short because some work is turned away. Across the minute that is ${count(refused)} ${refusedNoun(settings)}, with a peak of ${count(peak)}/s. The workers finished ${count(completed)} jobs. Capacity stayed ${capacity}/s.${settings.retry ? " A refused attempt can come back, so this count is attempts, not distinct jobs permanently lost." : ""}`,
    };
  }
  return { text: `Waiting. No job is refused, the longest wait reaches ${formatWait(run.longestWait)}, and the minute finished ${count(completed)} jobs.` };
}

function bigger(settings: QueueSettings): TutorAnswer {
  const run = runQueue(settings);
  const { capacity } = run;
  if (capacity >= ARRIVALS && settings.traffic === "steady") {
    return { text: `It wouldn’t change anything here. ${settings.workers} workers keep up, so the queue stays empty at any size.` };
  }
  if (settings.traffic === "burst") {
    const small = runQueue({ ...settings, limit: 240 });
    const large = runQueue({ ...settings, limit: 960 });
    const doneSmall = completedWork(small);
    const doneLarge = completedWork(large);
    const sameWork = Math.round(doneSmall) === Math.round(doneLarge);
    const goalLine = `${formatWait(small.longestWait)} ${small.longestWait <= GOAL_SECONDS + 0.01 ? "meets" : "does not meet"} the ${GOAL_SECONDS} s goal, and ${formatWait(large.longestWait)} ${large.longestWait <= GOAL_SECONDS + 0.01 ? "meets" : "does not meet"} it.`;
    return {
      text: sameWork
        ? `On this burst a limit of 240 finishes ${count(doneSmall)} jobs with a longest wait of ${formatWait(small.longestWait)}, and 960 finishes ${count(doneLarge)} with ${formatWait(large.longestWait)}. ${goalLine} Compare those completed totals with capacity ${capacity}/s; they are different numbers.`
        : `A larger queue can absorb a burst and complete more work. With limit 240 the minute finishes ${count(doneSmall)} jobs, refuses ${count(refusedAttempts(small))}, and the longest wait is ${formatWait(small.longestWait)}. With limit 960 it finishes ${count(doneLarge)}, refuses ${count(refusedAttempts(large))}, and the longest wait is ${formatWait(large.longestWait)}. ${goalLine} Capacity is still ${capacity}/s.`,
      ...(settings.limit === 960 ? {} : { show: { label: "Show me a limit of 960", settings: { limit: 960 } } }),
    };
  }
  const wait240 = formatWait(runQueue({ ...settings, limit: 240 }).longestWait);
  const wait960 = formatWait(runQueue({ ...settings, limit: 960 }).longestWait);
  const done240 = completedWork(runQueue({ ...settings, limit: 240 }));
  const done960 = completedWork(runQueue({ ...settings, limit: 960 }));
  return {
    text: `A bigger queue does not raise capacity. At ${capacity}/s, a limit of 240 has a longest wait of ${wait240} and finishes ${count(done240)} jobs; 960 waits ${wait960} and finishes ${count(done960)}. Same workers, longer line.`,
    ...(settings.limit === 960 ? {} : { show: { label: "Show me a limit of 960", settings: { limit: 960 } } }),
  };
}

function retryAnswer(settings: QueueSettings): TutorAnswer {
  const off = runQueue({ ...settings, retry: false });
  const on = runQueue({ ...settings, retry: true });
  const doneOff = completedWork(off);
  const doneOn = completedWork(on);
  const refusedOff = refusedAttempts(off);
  const refusedOn = refusedAttempts(on);
  if (settings.retry && Math.max(...on.refused) > 0) {
    const extra = doneOn - doneOff;
    const fresh = settings.traffic === "burst" ? "fresh arrivals after the rush" : `${ARRIVALS} fresh arrivals each second`;
    return {
      text: extra > 1
        ? `A refused job comes back later, on top of new arrivals. With retries off this minute finishes ${count(doneOff)} jobs and turns away ${count(refusedOff)} attempts. With retries on it finishes ${count(doneOn)} and turns away ${count(refusedOn)} attempts. Retries can complete previously refused work and also amplify refusals. At the end, about ${count(on.attempts[SECONDS]!)} attempts arrive each second while ${fresh} stay near ${settings.traffic === "burst" ? QUIET_ARRIVALS : ARRIVALS}.`
        : `A refused job comes back a second later, on top of the new ones. Fresh arrivals stay about ${settings.traffic === "burst" ? QUIET_ARRIVALS : ARRIVALS}/s. At the end of the minute about ${count(on.attempts[SECONDS]!)} attempts arrive and ${count(on.refused[SECONDS]!)} are refused. Those ${count(on.refused[SECONDS]!)} refused attempts are not ${count(on.refused[SECONDS]!)} distinct jobs permanently lost. Completed work this minute is ${count(doneOn)} jobs; with retries off it is ${count(doneOff)}.`,
    };
  }
  if (settings.retry) return { text: "Nothing is being refused right now, so there is nothing to retry. Retries only matter once the queue turns jobs away." };
  return {
      text: `If refused jobs come straight back, they arrive on top of new work. With retries off this minute finishes ${count(doneOff)} jobs and turns away ${count(refusedOff)} attempts. With retries on, the settings Try would apply finish ${count(doneOn)} and turn away ${count(refusedOn)} attempts. Retries can complete previously refused work and also amplify refusals.`,
    show: { label: "Show me with retries on", settings: { retry: true, limit: settings.limit } },
  };
}

function watchClimb(screen: TutorScreen): TutorAnswer {
  const run = runQueue(screen.settings);
  if (watchOpen(screen)) {
    const second = Math.min(SECONDS, Math.max(0, Math.floor(screen.playhead ?? 0)));
    const waiting = run.waiting[second] ?? 0;
    const wait = run.waits[second] ?? 0;
    return {
      text: `So far the chart only covers ${second} s. At that moment ${count(waiting)} jobs are waiting and a new job would wait ${formatWait(wait)}. ${ARRIVALS} are arriving and ${run.capacity} are finishing. I will not say what the rest of the minute does.`,
    };
  }
  const growth = ARRIVALS - run.capacity;
  return { text: `Every second ${ARRIVALS} join and ${run.capacity} leave, so the line grows by ${growth}. After a minute ${count(run.waiting[SECONDS]!)} are waiting, and a new job waits ${formatWait(run.longestWait)}.` };
}

const FIX_QUESTIONS: TutorQuestionId[] = ["why", "cost", "hint", "bigger", "retry"];

/** Step permissions live here. A question that this step does not allow returns null. */
export function dispatchAnswer(id: TutorQuestionId, screen: TutorScreen): TutorAnswer | null {
  const offered = questionsFor(screen).some((question) => question.id === id);
  const typedFix = screen.step === "fix" && FIX_QUESTIONS.includes(id);
  if (!offered && !typedFix) return null;
  return answerFor(id, screen);
}

function stepHidesResults(screen: TutorScreen): boolean {
  if (screen.step === "predict" || screen.step === "explain") return true;
  if (screen.step === "watch" && !screen.watchDone) return true;
  if (screen.step === "apply" && !screen.pickedRight) return true;
  return false;
}

const HIDDEN_HISTORY = "That earlier answer is hidden because this step does not show that result.";

/** Hide an earlier answer when the current step is not allowed to show that result. */
export function historicalAnswer(
  turn: { step: LessonStep; answer: string; watchDone?: boolean; playhead?: number },
  screen: TutorScreen,
): string {
  if (screen.step === "watch" && turn.step === "watch" && !screen.watchDone) {
    if (turn.watchDone) return HIDDEN_HISTORY;
    const current = Math.floor(screen.playhead ?? 0);
    const disclosed = Math.floor(turn.playhead ?? 0);
    if (disclosed > current) return HIDDEN_HISTORY;
    return turn.answer;
  }
  if (!stepHidesResults(screen)) return turn.answer;
  if (turn.step === screen.step) return turn.answer;
  return HIDDEN_HISTORY;
}

export function answerFor(id: TutorQuestionId, screen: TutorScreen): TutorAnswer {
  const { settings } = screen;
  const run = runQueue(settings);
  const { capacity } = run;
  switch (id) {
    case "why": return why(settings);
    case "cost": return cost(settings);
    case "hint":
      return settings.limit === null
        ? { text: "Leave the workers alone first. Ask what would happen if the queue could say “no”.", back: "Which control does that?" }
        : { text: `Work backwards from the goal. You want the last job in line to wait ${GOAL_SECONDS} seconds, and you know the line moves at ${capacity} jobs a second.`, back: "So how long can the line be?" };
    case "bigger": return bigger(settings);
    case "retry": return retryAnswer(settings);
    case "level": return { text: "I won’t spoil this one, because guessing first is what makes it stick. Look at the two numbers on screen: 400 arriving, 120 finishing.", back: "Where does the difference go, second after second?" };
    case "chart": return { text: "Left to right is one minute. Up is how long a job would wait if it joined the queue at that moment. A flat line means the wait stays the same. A rising line means each new job waits longer than the one before." };
    case "climb": return watchClimb(screen);
    case "fill": return { text: "This queue has no limit, so it never says it’s full. In a real system it stops when memory runs out, which takes everyone’s jobs down with it." };
    case "nudge": return { text: "I won’t write it for you, but here’s a place to start: say what the two rates are, then what a bigger queue does to each of them.", back: "Does it change either one?" };
    case "choose":
      return screen.pickedRight
        ? { text: "It’s the only choice that deals with 80 arriving and 50 finishing. The cap bounds the wait, pausing intake slows the source, and backing off saves the 50 calls for real work." }
        : { text: "Find the two rates first, like you did in the lesson: 80 tickets arrive each minute, 50 calls finish.", back: "Which choice still works when that gap never closes?" };
  }
}

/** Maps typed text to a built-in question for this step. Null means: use the model, or OFFLINE_MISS. */
export function matchQuestion(message: string, screen: TutorScreen): TutorQuestionId | null {
  const text = message.toLowerCase();
  const available = questionsFor(screen);
  const exact = available.find((question) => question.text.toLowerCase() === text.trim());
  if (exact) return exact.id;
  if (screen.step !== "fix") return null;
  if (/bigger|larger|(increase|raise) the (queue|limit)/.test(text)) return "bigger";
  if (/\bcosts?\b|trade-?off|downside/.test(text)) return "cost";
  if (/\bretr(y|ies|ying)\b/.test(text)) return "retry";
  if (/\bhint\b|\bstuck\b|what should i|what next/.test(text)) return "hint";
  if (/^why (is|isn.?t|did|didn.?t|does|doesn.?t) (this|it|that)\b.*(work|fix|broken|wait)/.test(text)) return "why";
  return null;
}

/**
 * Free-form model tutoring stays off. A number check cannot prove that a
 * sentence uses those numbers correctly, so displayed lesson numbers stay
 * application-owned and the offline tutor remains the lesson tutor.
 */
export function tutorAllowsModel(_screen: TutorScreen): boolean {
  return false;
}

/** Render the validated facts the tutor is allowed to rely on. */
export function renderValidatedFacts(screen: TutorScreen): string {
  const facts = screenFacts(screen);
  if (!("longestWait" in facts)) {
    return `On screen: ${facts.onScreen}. Arrivals ${facts.arrivalsPerSecond}/s, capacity ${facts.finishedCapacityPerSecond}/s.`;
  }
  return `Validated result: longest wait ${facts.longestWait}, completed work ${facts.completedWork}, capacity ${facts.finishedCapacityPerSecond}/s.`;
}

function visibleSecond(screen: TutorScreen): number {
  if (screen.step === "predict") return 0;
  if (screen.step === "watch" && !screen.watchDone) return Math.min(SECONDS, Math.max(0, Math.floor(screen.playhead ?? 0)));
  return SECONDS;
}

/** Facts for the model. It must use these numbers and never compute its own. */
export function screenFacts(screen: TutorScreen) {
  const run = runQueue(screen.settings);
  const hideResult = screen.step === "predict" || watchOpen(screen);
  const second = visibleSecond(screen);
  const longestSoFar = Math.max(0, ...run.waits.slice(0, second + 1));
  return {
    concept: "Backpressure",
    step: screen.step,
    onScreen: describeScreen(screen),
    settings: screen.settings,
    goalSeconds: GOAL_SECONDS,
    arrivalsPerSecond: ARRIVALS,
    finishedCapacityPerSecond: run.capacity,
    ...(hideResult ? (screen.step === "predict" ? {} : {
      playheadSeconds: second,
      waitingAtPlayhead: Math.round(run.waiting[second]!),
      waitAtPlayhead: formatWait(run.waits[second]!),
      longestWaitSoFar: formatWait(longestSoFar),
    }) : {
      longestWait: formatWait(run.longestWait),
      waitingAfterOneMinute: Math.round(run.waiting[SECONDS]!),
      refusedPerSecond: Math.round(run.refused[SECONDS]!),
      attemptsPerSecond: Math.round(run.attempts[SECONDS]!),
      finishedPerSecond: Math.round(finishedPerSecond(run, SECONDS)),
      completedWork: Math.round(completedWork(run)),
      refusedAttempts: Math.round(refusedAttempts(run)),
      meetsGoal: meetsGoal(screen.settings),
      solution: solutionFor(screen.settings),
    }),
  };
}
