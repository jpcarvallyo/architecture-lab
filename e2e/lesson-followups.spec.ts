import { expect, test, type Page } from "@playwright/test";
import { CONCEPT_DRILLS } from "../src/learning/concept-drills";

const DRILL = CONCEPT_DRILLS.find((item) => item.conceptId === "idempotency")!;
const DRILL_EXPLANATION = "A timeout means we do not know whether the charge happened, so a retry needs the same key.";
const BACKPRESSURE_EXPLANATION = "A bigger queue only makes the wait longer, so I would cap it and refuse extra work.";
const REVIEW_QUESTIONS = DRILL.explain.ideas.map((idea) => idea.review.question);

async function clearStorage(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab-learning");
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
}

async function finishIdempotency(page: Page) {
  await clearStorage(page);
  await page.goto("/concepts/idempotency");
  await page.getByRole("button", { name: DRILL.predict.options.find((option) => option.correct)!.text }).click();
  await page.getByRole("button", { name: "See what happens" }).click();
  for (let i = 1; i < DRILL.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).click();
  }
  await page.getByRole("button", { name: "Try to fix it" }).click();
  await page.getByRole("button", { name: DRILL.fix.choices.find((choice) => choice.works)!.text }).click();
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByTestId("lesson-explanation").fill(DRILL_EXPLANATION);
  await page.getByRole("button", { name: "Check my answer" }).click();
  for (const idea of DRILL.explain.ideas) {
    await page.getByRole("checkbox", { name: idea.text }).click();
  }
  await page.getByRole("button", { name: "Try it somewhere new" }).click();
  await page.getByRole("button", { name: DRILL.apply.options.find((option) => option.correct)!.text }).click();
  await expect(page.getByRole("button", { name: "Next concept" })).toBeVisible();
}

async function readProgress(page: Page, conceptId: string) {
  return page.evaluate(async (id) => {
    const db = await import("/src/learning/learning-db.ts");
    return db.loadProgress(id);
  }, conceptId);
}

function addDays(from: Date, days: number): Date {
  const next = new Date(from);
  next.setDate(next.getDate() + days);
  return next;
}

test("reviewing one concept four times covers all three ideas", async ({ page }) => {
  await finishIdempotency(page);
  const asked: string[] = [];
  let when = addDays(new Date(), 1);
  for (let round = 0; round < 4; round += 1) {
    await page.clock.install({ time: when });
    await page.goto("/concepts");
    await expect(page.getByTestId("concept-review")).toBeVisible();
    const question = await page.locator("label[for='concept-review-answer']").innerText();
    asked.push(question);
    await page.getByTestId("concept-review-answer").fill("I remember this idea.");
    await page.getByRole("button", { name: "Show the answer" }).click();
    await page.getByRole("button", { name: "I had it" }).click();
    await expect(page.getByTestId("concept-review")).toHaveCount(0);
    const saved = await readProgress(page, "idempotency");
    const due = saved.review?.dueOn;
    if (!due) throw new Error("review date missing");
    const [year, month, day] = due.split("-").map(Number);
    when = new Date(year!, month! - 1, day!);
  }
  expect(new Set(asked).size).toBe(3);
  expect(REVIEW_QUESTIONS.every((question) => asked.includes(question))).toBe(true);
});

test("typing during speech is kept", async ({ page, context }) => {
  await context.grantPermissions(["microphone"]);
  await page.addInitScript(() => {
    class FakeRecognition {
      continuous = false;
      interimResults = false;
      lang = "";
      onresult: ((event: { resultIndex: number; results: Array<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null = null;
      onerror: ((event: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        (window as unknown as { __speech?: FakeRecognition }).__speech = this;
      }
      stop() {
        this.onend?.();
      }
    }
    const scope = window as unknown as { SpeechRecognition: typeof FakeRecognition; webkitSpeechRecognition: typeof FakeRecognition };
    scope.SpeechRecognition = FakeRecognition;
    scope.webkitSpeechRecognition = FakeRecognition;
    const media = navigator.mediaDevices ?? ({} as MediaDevices);
    media.getUserMedia = async () => ({ getTracks: () => [{ stop() {} }] }) as unknown as MediaStream;
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: media });
  });
  await clearStorage(page);
  await page.goto("/concepts/idempotency");
  await page.getByRole("button", { name: DRILL.predict.options.find((option) => option.correct)!.text }).click();
  await page.getByRole("button", { name: "See what happens" }).click();
  for (let i = 1; i < DRILL.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).click();
  }
  await page.getByRole("button", { name: "Try to fix it" }).click();
  await page.getByRole("button", { name: DRILL.fix.choices.find((choice) => choice.works)!.text }).click();
  await page.getByRole("button", { name: "Explain it" }).click();
  await expect(page.getByText("Your browser may send audio to its speech service.")).toBeVisible();
  await page.getByTestId("lesson-explanation").fill(DRILL_EXPLANATION);
  await page.getByRole("button", { name: "Speak your answer" }).click();
  await expect(page.getByText("Listening", { exact: true })).toBeVisible();
  await page.getByTestId("lesson-explanation").fill(`${DRILL_EXPLANATION} Typed while listening.`);
  await page.evaluate(() => {
    const speech = (window as unknown as { __speech?: { onresult: ((event: unknown) => void) | null } }).__speech;
    speech?.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: "and the key stays the same" } }],
    });
  });
  await expect(page.getByTestId("lesson-explanation")).toHaveValue(`${DRILL_EXPLANATION} Typed while listening. and the key stays the same`);
});

test("a revised speech result replaces the earlier spoken words after typing", async ({ page, context }) => {
  await context.grantPermissions(["microphone"]);
  await page.addInitScript(() => {
    class FakeRecognition {
      continuous = false;
      interimResults = false;
      lang = "";
      onresult: ((event: { resultIndex: number; results: Array<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null = null;
      onerror: ((event: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        (window as unknown as { __speech?: FakeRecognition }).__speech = this;
      }
      stop() {
        this.onend?.();
      }
    }
    const scope = window as unknown as { SpeechRecognition: typeof FakeRecognition; webkitSpeechRecognition: typeof FakeRecognition };
    scope.SpeechRecognition = FakeRecognition;
    scope.webkitSpeechRecognition = FakeRecognition;
    const media = navigator.mediaDevices ?? ({} as MediaDevices);
    media.getUserMedia = async () => ({ getTracks: () => [{ stop() {} }] }) as unknown as MediaStream;
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: media });
  });
  await clearStorage(page);
  await page.goto("/concepts/idempotency");
  await page.getByRole("button", { name: DRILL.predict.options.find((option) => option.correct)!.text }).click();
  await page.getByRole("button", { name: "See what happens" }).click();
  for (let i = 1; i < DRILL.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).click();
  }
  await page.getByRole("button", { name: "Try to fix it" }).click();
  await page.getByRole("button", { name: DRILL.fix.choices.find((choice) => choice.works)!.text }).click();
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByRole("button", { name: "Speak your answer" }).click();
  await expect(page.getByText("Listening", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const speech = (window as unknown as { __speech?: { onresult: ((event: unknown) => void) | null } }).__speech;
    speech?.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: "the key word" } }],
    });
  });
  await expect(page.getByTestId("lesson-explanation")).toHaveValue("the key word");
  await page.getByTestId("lesson-explanation").fill("the key word please");
  await page.evaluate(() => {
    const speech = (window as unknown as { __speech?: { onresult: ((event: unknown) => void) | null } }).__speech;
    speech?.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: "the keyword is saved first" } }],
    });
  });
  await expect(page.getByTestId("lesson-explanation")).toHaveValue("the keyword is saved first please");
});

test("editing a checked answer shows Check again and keeps the ideas", async ({ page }) => {
  await clearStorage(page);
  await page.goto("/concepts/idempotency");
  await page.getByRole("button", { name: DRILL.predict.options.find((option) => option.correct)!.text }).click();
  await page.getByRole("button", { name: "See what happens" }).click();
  for (let i = 1; i < DRILL.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).click();
  }
  await page.getByRole("button", { name: "Try to fix it" }).click();
  await page.getByRole("button", { name: DRILL.fix.choices.find((choice) => choice.works)!.text }).click();
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByTestId("lesson-explanation").fill(DRILL_EXPLANATION);
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByText("Did you say these?")).toBeVisible();
  await page.getByTestId("lesson-explanation").fill(`${DRILL_EXPLANATION} Also save the key first.`);
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  await expect(page.getByText("Did you say these?")).toBeVisible();
  for (const idea of DRILL.explain.ideas) {
    await expect(page.getByRole("checkbox", { name: idea.text })).toBeVisible();
  }
});

test("replaying a finished lesson hides the ideas until Check is pressed again", async ({ page }) => {
  await clearStorage(page);
  await page.getByRole("button", { name: "Concepts", exact: true }).click();
  await page.getByTestId("concept-open-backpressure").click();
  await page.getByRole("button", { name: "Keeps climbing" }).click();
  await page.getByRole("button", { name: "Run it" }).click();
  await expect(page.getByRole("button", { name: "Now fix it" })).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Now fix it" }).click();
  await page.getByRole("button", { name: "240" }).click();
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByTestId("lesson-explanation").fill(BACKPRESSURE_EXPLANATION);
  await page.getByRole("button", { name: "Check it against the key ideas" }).click();
  await page.getByRole("checkbox", { name: "Jobs arrive faster than they’re finished, so the extra work piles up." }).click();
  await page.getByRole("button", { name: "Try it somewhere new" }).click();
  await page.getByRole("button", { name: "Cap the pending list, pause intake when it’s full, and back off on retries" }).click();
  const finished = await readProgress(page, "backpressure");

  await page.getByRole("button", { name: "Concepts, distributed systems" }).click();
  await page.getByTestId("concept-open-backpressure").click();
  await page.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(page.getByTestId("lesson-explanation")).toHaveValue(BACKPRESSURE_EXPLANATION);
  await expect(page.getByText("Did you get these across?")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Check it against the key ideas" })).toBeVisible();
  const replayed = await readProgress(page, "backpressure");
  expect(replayed.explanation).toBe(BACKPRESSURE_EXPLANATION);
  expect(replayed.tickedIdeas).toEqual(finished.tickedIdeas);
  expect(replayed.review).toEqual(finished.review);

  await page.getByRole("button", { name: "Check it against the key ideas" }).click();
  await expect(page.getByText("Did you get these across?")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Jobs arrive faster than they’re finished, so the extra work piles up." })).toBeChecked();
});

test("replaying a finished drill hides the ideas until Check my answer", async ({ page }) => {
  await finishIdempotency(page);
  const finished = await readProgress(page, "idempotency");
  await page.getByRole("button", { name: "Concepts, distributed systems" }).click();
  await page.getByTestId("concept-open-idempotency").click();
  await page.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(page.getByTestId("lesson-explanation")).toHaveValue(DRILL_EXPLANATION);
  await expect(page.getByText("Did you say these?")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Check my answer" })).toBeVisible();
  const replayed = await readProgress(page, "idempotency");
  expect(replayed.explanation).toBe(DRILL_EXPLANATION);
  expect(replayed.tickedIdeas).toEqual(finished.tickedIdeas);
  expect(replayed.review).toEqual(finished.review);

  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByText("Did you say these?")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: DRILL.explain.ideas[0]!.text })).toBeChecked();
});

test("reloading an unfinished lesson keeps its checked ideas", async ({ page }) => {
  await clearStorage(page);
  await page.goto("/concepts/idempotency");
  await page.getByRole("button", { name: DRILL.predict.options.find((option) => option.correct)!.text }).click();
  await page.getByRole("button", { name: "See what happens" }).click();
  for (let i = 1; i < DRILL.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).click();
  }
  await page.getByRole("button", { name: "Try to fix it" }).click();
  await page.getByRole("button", { name: DRILL.fix.choices.find((choice) => choice.works)!.text }).click();
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByTestId("lesson-explanation").fill(DRILL_EXPLANATION);
  await page.getByRole("button", { name: "Check my answer" }).click();
  await page.getByRole("checkbox", { name: DRILL.explain.ideas[0]!.text }).click();
  await expect.poll(async () => (await readProgress(page, "idempotency")).tickedIdeas).toContain(DRILL.explain.ideas[0]!.id);
  await page.reload();
  await expect(page.getByText("Did you say these?")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: DRILL.explain.ideas[0]!.text })).toBeChecked();
});

test("with no model, the lesson says nothing about AI grading", async ({ page }) => {
  await clearStorage(page);
  await page.goto("/concepts/idempotency");
  await page.getByRole("button", { name: DRILL.predict.options.find((option) => option.correct)!.text }).click();
  await page.getByRole("button", { name: "See what happens" }).click();
  for (let i = 1; i < DRILL.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).click();
  }
  await page.getByRole("button", { name: "Try to fix it" }).click();
  await page.getByRole("button", { name: DRILL.fix.choices.find((choice) => choice.works)!.text }).click();
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByTestId("lesson-explanation").fill(DRILL_EXPLANATION);
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByText("Did you say these?")).toBeVisible();
  await expect(page.getByText("AI grading")).toHaveCount(0);
  await expect(page.getByText("Grading didn't work")).toHaveCount(0);
  await expect(page.getByTestId("lesson-grade-model-opt-in")).toHaveCount(0);
});

test("a failed grading request asks for the checklist", async ({ page }) => {
  await page.route("**/api/lesson-grade/status", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ available: true }) });
  });
  await page.route("**/api/lesson-grade", async (route) => {
    if (route.request().method() === "POST") {
      await route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "The model provider did not return an answer." }) });
      return;
    }
    await route.fallback();
  });
  await clearStorage(page);
  await page.goto("/concepts/idempotency");
  await page.getByRole("button", { name: DRILL.predict.options.find((option) => option.correct)!.text }).click();
  await page.getByRole("button", { name: "See what happens" }).click();
  for (let i = 1; i < DRILL.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).click();
  }
  await page.getByRole("button", { name: "Try to fix it" }).click();
  await page.getByRole("button", { name: DRILL.fix.choices.find((choice) => choice.works)!.text }).click();
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByTestId("lesson-grade-model-opt-in").check();
  await page.getByTestId("lesson-explanation").fill(DRILL_EXPLANATION);
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByText("Grading didn't work. Use the checklist above.")).toBeVisible();
  await expect(page.getByText("Did you say these?")).toBeVisible();
});
