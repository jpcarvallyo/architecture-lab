import { describe, expect, it } from "vitest";
import { LIMITS, START, formatWait, runQueue, solutionFor, type QueueSettings } from "./queue-model";
import {
  answerFor,
  completedWork,
  dispatchAnswer,
  historicalAnswer,
  matchQuestion,
  modelReplyUsesOnlyFacts,
  questionsFor,
  refusedAttempts,
  screenFacts,
  stampFor,
  tutorAllowsModel,
  type LessonStep,
  type TutorScreen,
} from "./lesson-tutor";
import { applyTutorPatch, previewTutorPatch, proposalMayApply } from "./tutor-proposal";
import { handbookCallbackIsCurrent } from "./handbook-request";
import { discoveryAfterChange } from "./tutor-discovery";

const fix = (settings: Partial<QueueSettings> = {}): TutorScreen => ({ step: "fix", settings: { ...START, ...settings } });
const burstNine = (limit: number | null): QueueSettings => ({ workers: 9, limit, traffic: "burst", retry: false });

describe("lesson tutor", () => {
  it("explains a limit that is set too high", () => {
    const answer = answerFor("why", fix({ limit: 960 }));
    const run = runQueue({ ...START, limit: 960 });
    expect(answer.text).toContain(`960 waiting ÷ 120 finished each second is ${formatWait(run.longestWait)}`);
    expect(answer.back).toBe("How many jobs can 3 workers finish in 2 seconds?");
  });

  it("explains both fixes differently", () => {
    expect(answerFor("why", fix({ limit: 240 })).text).toContain("Nothing got faster");
    expect(answerFor("why", fix({ workers: 10 })).text).toContain("You fixed the cause");
  });

  it("explains no limit with the lesson's own numbers", () => {
    const run = runQueue(START);
    const { text } = answerFor("why", fix());
    expect(text).toContain(Math.round(run.waiting[60]!).toLocaleString("en-US"));
    expect(text).toContain(formatWait(run.longestWait));
    expect(text).toContain("16,800");
    expect(text).toContain("2 min 20 s");
  });

  it("asks why it worked only when the goal is met", () => {
    expect(questionsFor(fix({ limit: 960 }))[0]!.text).toBe("Why isn’t this fixed?");
    expect(questionsFor(fix({ limit: 240 }))[0]!.text).toBe("Why did this work?");
  });

  it("does not reveal the result during Predict", () => {
    const screen: TutorScreen = { step: "predict", settings: START };
    const all = questionsFor(screen).map((question) => JSON.stringify(answerFor(question.id, screen))).join(" ");
    expect(all).not.toMatch(/2 min|16,800|280|keeps? climbing/);
    expect(screenFacts(screen)).not.toHaveProperty("longestWait");
    expect(tutorAllowsModel(screen)).toBe(false);
  });

  it("names the settings each answer was about", () => {
    expect(stampFor(fix({ limit: 240, retry: true }))).toBe("With 3 workers, limit 240, retries on");
  });

  it("matches typed questions, and leaves the rest alone", () => {
    expect(matchQuestion("why didn't this work", fix({ limit: 960 }))).toBe("why");
    expect(matchQuestion("what if they retry?", fix())).toBe("retry");
    expect(matchQuestion("who invented queues?", fix())).toBeNull();
    expect(matchQuestion("why is Kafka popular?", fix())).toBeNull();
  });

  it("gives a clean answer for every screen the lesson can show", () => {
    const screens: TutorScreen[] = (["predict", "watch", "explain", "apply"] as LessonStep[]).map((step) => ({
      step,
      settings: START,
      watchDone: step === "watch",
    }));
    screens.push({ step: "watch", settings: START, playhead: 10, watchDone: false });
    for (let workers = 1; workers <= 12; workers += 1) {
      for (const limit of LIMITS) {
        for (const traffic of ["steady", "burst"] as const) {
          for (const retry of [false, true]) screens.push(fix({ workers, limit, traffic, retry }));
        }
      }
    }
    for (const screen of screens) {
      for (const question of questionsFor(screen)) {
        const answer = answerFor(question.id, screen);
        expect(JSON.stringify(answer)).not.toMatch(/NaN|Infinity|undefined/);
        const limit = answer.show?.settings.limit;
        if (limit !== undefined) expect(LIMITS).toContain(limit);
      }
    }
  });

  it("uses runQueue completed work for a 9-worker burst, not capacity", () => {
    const smallSettings = burstNine(240);
    const largeSettings = burstNine(960);
    const small = runQueue(smallSettings);
    const large = runQueue(largeSettings);
    expect(small.longestWait).toBeCloseTo(2 / 3, 2);
    expect(large.longestWait).toBeCloseTo(10 / 9, 2);
    expect(Math.round(completedWork(small))).toBe(6840);
    expect(Math.round(completedWork(large))).toBe(7000);
    expect(Math.round(refusedAttempts(small))).toBe(160);
    expect(Math.round(refusedAttempts(large))).toBe(0);
    expect(small.capacity).toBe(360);

    const whySmall = answerFor("why", fix(smallSettings)).text;
    const whyLarge = answerFor("why", fix(largeSettings)).text;
    const bigger = answerFor("bigger", fix(smallSettings)).text;
    expect(whySmall).toContain("6,840");
    expect(whyLarge).toContain("7,000");
    expect(bigger).toContain("6,840");
    expect(bigger).toContain("7,000");
    expect(bigger).not.toMatch(/same work done/i);
    expect(bigger).not.toMatch(/doesn’t finish anything extra|doesn't finish anything extra/);
    expect(whySmall).not.toContain("360 jobs");
    expect(solutionFor(smallSettings)).toBeNull();
    expect(solutionFor(largeSettings)).toBeNull();
  });

  it("uses runQueue for burst retries instead of claiming no extra work", () => {
    const offSettings: QueueSettings = { ...START, limit: 240, traffic: "burst", retry: false };
    const onSettings: QueueSettings = { ...offSettings, retry: true };
    const off = runQueue(offSettings);
    const on = runQueue(onSettings);
    expect(Math.round(completedWork(off))).toBe(4440);
    expect(Math.round(refusedAttempts(off))).toBe(2560);
    expect(Math.round(completedWork(on))).toBe(4722);
    expect(Math.round(refusedAttempts(on))).toBe(11236);

    const retryOff = answerFor("retry", fix(offSettings)).text;
    const retryOn = answerFor("retry", fix(onSettings)).text;
    expect(retryOff).toContain("4,440");
    expect(retryOff).toContain("4,722");
    expect(retryOff).not.toMatch(/no extra work done/);
    expect(retryOn).toContain("4,722");
    expect(retryOn).toContain("11,236");
    expect(retryOn).toMatch(/amplify|amplified/);
  });

  it("does not treat steady retry refusals as distinct jobs permanently lost", () => {
    const settings: QueueSettings = { ...START, limit: 240, retry: true };
    const run = runQueue(settings);
    expect(Math.round(run.attempts[60]!)).toBe(1407);
    expect(Math.round(run.refused[60]!)).toBe(1287);
    const why = answerFor("why", fix(settings)).text;
    const retry = answerFor("retry", fix(settings)).text;
    const blob = `${why} ${retry}`;
    expect(blob).toContain("1,287");
    expect(blob).toMatch(/attempt/);
    expect(blob).toMatch(/not 1,287/);
    expect(why).not.toMatch(/you refuse hear/);
  });

  it("does not invent money costs or equate capacity with completed work", () => {
    const why = answerFor("why", fix({ workers: 12 })).text;
    const cost = answerFor("cost", fix({ workers: 12 })).text;
    const blob = `${why} ${cost}`;
    expect(blob).not.toMatch(/paying|\$|dollars?/i);
    expect(blob).toContain("480");
    expect(blob).toContain("400");
    expect(runQueue({ ...START, workers: 12 }).capacity).toBe(480);
    expect(Math.round(completedWork(runQueue({ ...START, workers: 12 })))).toBe(24000);
  });

  it("keeps unfinished Watch facts at the playhead", () => {
    const screen: TutorScreen = { step: "watch", settings: START, playhead: 10, watchDone: false };
    const facts = screenFacts(screen);
    const run = runQueue(START);
    expect(facts).not.toHaveProperty("waitingAfterOneMinute");
    expect(facts).not.toHaveProperty("longestWait");
    expect(facts).toMatchObject({ waitingAtPlayhead: Math.round(run.waiting[10]!), playheadSeconds: 10 });
    const answers = questionsFor(screen).map((question) => answerFor(question.id, screen).text).join(" ");
    expect(answers).not.toContain("16,800");
    expect(answers).not.toContain("2 min 20 s");
    expect(tutorAllowsModel(screen)).toBe(false);
  });

  it("keeps free-form model tutoring off, including steps that previously allowed it", () => {
    expect(tutorAllowsModel({ step: "explain", settings: START })).toBe(false);
    expect(tutorAllowsModel({ step: "apply", settings: START, pickedRight: false })).toBe(false);
    expect(tutorAllowsModel({ step: "apply", settings: START, pickedRight: true })).toBe(false);
    expect(tutorAllowsModel(fix({ limit: 240 }))).toBe(false);
    expect(tutorAllowsModel({ step: "watch", settings: START, watchDone: true })).toBe(false);
  });

  it("refuses a Fix answer when the dispatcher is on Predict", () => {
    expect(dispatchAnswer("why", { step: "predict", settings: START })).toBeNull();
    expect(dispatchAnswer("level", { step: "predict", settings: START })?.text).toContain("400 arriving");
  });

  it("hides a Fix answer after the learner returns to Predict", () => {
    const fixAnswer = answerFor("why", fix({ limit: 960 })).text;
    expect(fixAnswer).toContain("8 s");
    expect(historicalAnswer({ step: "fix", answer: fixAnswer }, { step: "predict", settings: START })).not.toContain("8 s");
  });

  it("does not say a 2 s burst wait and an 8 s burst wait both meet the goal", () => {
    const text = answerFor("bigger", fix({ traffic: "burst" })).text;
    const small = runQueue({ ...START, traffic: "burst", limit: 240 });
    const large = runQueue({ ...START, traffic: "burst", limit: 960 });
    expect(formatWait(small.longestWait)).toBe("2 s");
    expect(formatWait(large.longestWait)).toBe("8 s");
    expect(text).toContain("2 s");
    expect(text).toContain("8 s");
    expect(text).not.toMatch(/Both waits can meet/);
    expect(text).toMatch(/2 s meets/);
    expect(text).toMatch(/8 s does not/);
  });

  it("says meeting the wait goal is not the lesson discovery when the solution is missing", () => {
    const settings = { ...START, workers: 9, limit: 240, traffic: "burst" as const };
    expect(solutionFor(settings)).toBeNull();
    expect(runQueue(settings).longestWait).toBeLessThanOrEqual(2);
    expect(answerFor("why", fix(settings)).text).toMatch(/not the same as finding/);
  });

  it("says fresh arrivals drop to 60/s after the burst", () => {
    expect(answerFor("why", fix({ traffic: "burst", limit: 240 })).text).toContain("60/s");
  });

  it("says burst retries leave fresh arrivals at 60/s when completed work does not rise", () => {
    const settings = { ...START, workers: 1, limit: 120, traffic: "burst" as const, retry: true };
    const on = runQueue(settings);
    const off = runQueue({ ...settings, retry: false });
    expect(Math.round(completedWork(on))).toBe(Math.round(completedWork(off)));
    expect(Math.round(off.attempts[60]!)).toBe(60);
    const text = answerFor("retry", fix(settings)).text;
    expect(text).toContain("60/s");
    expect(text).not.toContain("400/s");
    expect(text).toContain(Math.round(on.attempts[60]!).toLocaleString("en-US"));
  });

  it("keeps the steady retry fresh-arrival rate at 400/s", () => {
    const text = answerFor("retry", fix({ limit: 240, retry: true })).text;
    expect(text).toContain("400/s");
    expect(text).not.toContain("60/s");
  });

  it("hides a finished Watch answer after the playhead restarts", () => {
    const finished = answerFor("climb", { step: "watch", settings: START, watchDone: true }).text;
    expect(finished).toContain("16,800");
    const hidden = historicalAnswer(
      { step: "watch", answer: finished, watchDone: true, playhead: 60 },
      { step: "watch", settings: START, watchDone: false, playhead: 0 },
    );
    expect(hidden).not.toContain("16,800");
    expect(hidden).not.toContain("2 min 20 s");
  });

  it("keeps a finished Watch answer while that finished minute is still on screen", () => {
    const finished = answerFor("climb", { step: "watch", settings: START, watchDone: true }).text;
    expect(historicalAnswer(
      { step: "watch", answer: finished, watchDone: true, playhead: 60 },
      { step: "watch", settings: START, watchDone: true, playhead: 60 },
    )).toBe(finished);
  });

  it("hides a later partial Watch answer after the playhead restarts", () => {
    const partial = answerFor("climb", { step: "watch", settings: START, watchDone: false, playhead: 20 }).text;
    expect(partial).toContain("20 s");
    expect(historicalAnswer(
      { step: "watch", answer: partial, watchDone: false, playhead: 20 },
      { step: "watch", settings: START, watchDone: false, playhead: 0 },
    )).not.toContain("20 s");
  });

  it("calculates a Try proposal from the exact proposed settings", () => {
    const answer = answerFor("retry", fix({ limit: null }));
    expect(answer.show?.settings).toEqual({ retry: true, limit: null });
    const proposed = runQueue({ ...START, retry: true, limit: null });
    expect(answer.text).toContain(Math.round(completedWork(proposed)).toLocaleString("en-US"));
  });

  it("rejects a model reply whose number is not in the validated facts", () => {
    const facts = screenFacts(fix({ limit: 240 }));
    expect(modelReplyUsesOnlyFacts("The longest wait is 2 s.", facts)).toBe(true);
    expect(modelReplyUsesOnlyFacts("The longest wait is 99 s.", facts)).toBe(false);
  });
});

describe("tutor proposals and discovery", () => {
  it("previews every changed setting and rejects an illegal patch", () => {
    const current = { ...START, limit: 240 };
    expect(previewTutorPatch(current, { limit: 480, retry: true })).toEqual([
      "limit 480",
      "retries on",
    ]);
    expect(applyTutorPatch(current, { workers: 99 })).toBeNull();
    expect(applyTutorPatch(current, { limit: 480 })).toEqual({ ...current, limit: 480 });
  });

  it("does not award discovery for a tutor demonstration, Undo, or a trivial later edit", () => {
    const assisted = new Set<"limit" | "workers">();
    const demonstrated = discoveryAfterChange({
      settings: { ...START, limit: 240 },
      alreadyFound: { limit: false, workers: false },
      assisted,
      source: "tutor",
    });
    expect(demonstrated.award).toBeNull();
    expect(demonstrated.assisted.has("limit")).toBe(true);

    const undone = discoveryAfterChange({
      settings: START,
      alreadyFound: { limit: false, workers: false },
      assisted: demonstrated.assisted,
      source: "learner",
    });
    expect(undone.award).toBeNull();

    const trivial = discoveryAfterChange({
      settings: { ...START, limit: 240, retry: true },
      alreadyFound: { limit: false, workers: false },
      assisted: demonstrated.assisted,
      source: "learner",
    });
    expect(trivial.award).toBeNull();
  });

  it("refuses to apply a proposal after a lock, a step change, or a reference exit", () => {
    const live = {
      proposalGeneration: 4,
      currentGeneration: 4,
      step: "fix" as const,
      interviewClosed: false,
      referenceOpen: false,
    };
    expect(proposalMayApply(live)).toBe(true);
    expect(proposalMayApply({ ...live, interviewClosed: true })).toBe(false);
    expect(proposalMayApply({ ...live, step: "watch" })).toBe(false);
    expect(proposalMayApply({ ...live, referenceOpen: true })).toBe(false);
    expect(proposalMayApply({ ...live, currentGeneration: 5 })).toBe(false);
  });

  it("ignores a handbook callback from an older request or another concept", () => {
    expect(handbookCallbackIsCurrent({
      requestId: 2,
      activeRequestId: 2,
      requestConceptId: "isolation",
      currentConceptId: "isolation",
    })).toBe(true);
    expect(handbookCallbackIsCurrent({
      requestId: 1,
      activeRequestId: 2,
      requestConceptId: "isolation",
      currentConceptId: "isolation",
    })).toBe(false);
    expect(handbookCallbackIsCurrent({
      requestId: 2,
      activeRequestId: 2,
      requestConceptId: "isolation",
      currentConceptId: "caching",
    })).toBe(false);
  });

  it("keeps a discovery the learner earned before the tutor demonstration", () => {
    const kept = discoveryAfterChange({
      settings: { ...START, limit: 240 },
      alreadyFound: { limit: true, workers: false },
      assisted: new Set(),
      source: "tutor",
    });
    expect(kept.award).toBeNull();
    expect(kept.assisted.has("limit")).toBe(false);
  });
});
