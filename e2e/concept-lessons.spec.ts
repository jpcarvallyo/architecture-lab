import { expect, test, type Page } from "@playwright/test";
import { CONCEPT_DRILLS } from "../src/learning/concept-drills";

const EXPLANATION = "A timeout means we do not know whether the charge happened, so a retry needs the same key.";

async function clearLearning(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab-learning");
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
}

async function openConcept(page: Page, id: string) {
  await page.getByRole("button", { name: "Concepts", exact: true }).click();
  await page.getByTestId(`concept-open-${id}`).click();
  await expect(page.getByTestId("lesson-step-heading")).toBeVisible();
}

async function finishIdempotency(page: Page, input: "mouse" | "keyboard") {
  const drill = CONCEPT_DRILLS.find((item) => item.conceptId === "idempotency")!;
  const predict = drill.predict.options.find((option) => option.correct)!;
  const working = drill.fix.choices.find((choice) => choice.works)!;
  const apply = drill.apply.options.find((option) => option.correct)!;
  if (input === "mouse") {
    await page.getByRole("button", { name: predict.text }).click();
    await page.getByRole("button", { name: "See what happens" }).click();
    for (let i = 1; i < drill.watch.steps.length; i += 1) {
      await page.getByRole("button", { name: "Show what happens next" }).click();
    }
    await page.getByRole("button", { name: "Try to fix it" }).click();
    await page.getByRole("button", { name: working.text }).click();
    await page.getByRole("button", { name: "Explain it" }).click();
    await page.getByTestId("lesson-explanation").fill(EXPLANATION);
    await page.getByRole("button", { name: "Check my answer" }).click();
    await page.getByRole("button", { name: "Try it somewhere new" }).click();
    await page.getByRole("button", { name: apply.text }).click();
  } else {
    await page.getByRole("button", { name: predict.text }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "See what happens" }).focus();
    await page.keyboard.press("Enter");
    for (let i = 1; i < drill.watch.steps.length; i += 1) {
      await page.getByRole("button", { name: "Show what happens next" }).focus();
      await page.keyboard.press("Enter");
    }
    await page.getByRole("button", { name: "Try to fix it" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: working.text }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Explain it" }).focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("lesson-explanation").focus();
    await page.keyboard.type(EXPLANATION);
    await page.getByRole("button", { name: "Check my answer" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Try it somewhere new" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: apply.text }).focus();
    await page.keyboard.press("Enter");
  }
  await expect(page.getByRole("button", { name: "Next concept" })).toBeVisible();
}

test("one concept lesson works from start to finish by mouse", async ({ page }) => {
  await clearLearning(page);
  await openConcept(page, "idempotency");
  await finishIdempotency(page, "mouse");
});

test("another concept lesson works by keyboard only", async ({ page }) => {
  await clearLearning(page);
  await openConcept(page, "consistency");
  const drill = CONCEPT_DRILLS.find((item) => item.conceptId === "consistency")!;
  const predict = drill.predict.options.find((option) => option.correct)!;
  const working = drill.fix.choices.find((choice) => choice.works)!;
  const apply = drill.apply.options.find((option) => option.correct)!;
  await page.getByRole("button", { name: predict.text }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "See what happens" }).focus();
  await page.keyboard.press("Enter");
  for (let i = 1; i < drill.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).focus();
    await page.keyboard.press("Enter");
  }
  await page.getByRole("button", { name: "Try to fix it" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: working.text }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Explain it" }).focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("lesson-explanation").focus();
  await page.keyboard.type(EXPLANATION);
  await page.getByRole("button", { name: "Check my answer" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Try it somewhere new" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: apply.text }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Next concept" })).toBeVisible();
});

test("each of the 17 concepts opens its lesson and keeps its reference sections", async ({ page }) => {
  await page.goto("/concepts");
  for (const drill of CONCEPT_DRILLS) {
    await page.getByTestId(`concept-open-${drill.conceptId}`).click();
    await expect(page.getByTestId("lesson-step-heading")).toBeVisible();
    await expect(page.getByTestId("lesson-reference")).toBeVisible();
    await page.getByTestId("lesson-reference").click();
    await expect(page.getByTestId("concept-page")).toBeVisible();
    await expect(page.getByTestId("concept-explanation")).toBeVisible();
    await expect(page.getByTestId("concept-analogy")).toBeVisible();
    await expect(page.getByTestId("concept-visual")).toBeVisible();
    await expect(page.getByTestId("concept-when")).toBeVisible();
    await expect(page.getByTestId("concept-tradeoffs")).toBeVisible();
    await expect(page.getByTestId("concept-example")).toBeVisible();
    await expect(page.getByTestId("concept-takeaway")).toBeVisible();
    await expect(page.getByTestId("concept-related")).toBeVisible();
    await page.getByRole("button", { name: "Concept library" }).click();
    await expect(page.getByTestId("concept-library")).toBeVisible();
  }
});

test("ideas and fix outcomes stay hidden until the learner asks or picks", async ({ page }) => {
  await clearLearning(page);
  await openConcept(page, "idempotency");
  const drill = CONCEPT_DRILLS.find((item) => item.conceptId === "idempotency")!;
  await page.getByRole("button", { name: drill.predict.options[2]!.text }).click();
  await page.getByRole("button", { name: "See what happens" }).click();
  for (let i = 1; i < drill.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).click();
  }
  await page.getByRole("button", { name: "Try to fix it" }).click();
  await expect(page.getByText("Works.")).toHaveCount(0);
  await expect(page.getByText("Doesn't work.")).toHaveCount(0);
  await expect(page.getByText(drill.fix.choices[1]!.happens)).toHaveCount(0);
  await page.getByRole("button", { name: drill.fix.choices[1]!.text }).click();
  await expect(page.getByText("Works.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Explain it" }).click();
  for (const idea of drill.explain.ideas) {
    await expect(page.getByText(idea.text)).toHaveCount(0);
  }
  await page.getByTestId("lesson-explanation").fill(EXPLANATION);
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByText(drill.explain.ideas[0]!.text)).toBeVisible();
});

test("reloading in the middle of each step keeps picks, revealed steps, and text", async ({ page }) => {
  await clearLearning(page);
  await page.goto("/concepts/idempotency");
  const drill = CONCEPT_DRILLS.find((item) => item.conceptId === "idempotency")!;
  await page.getByRole("button", { name: drill.predict.options[0]!.text }).click();
  await expect.poll(async () => page.evaluate(async () => {
    const db = await import("/src/learning/learning-db.ts");
    return (await db.loadProgress("idempotency")).predictPick;
  })).toBe(0);
  await page.reload();
  await expect(page.getByText(drill.predict.options[0]!.reply)).toBeVisible();

  await page.getByRole("button", { name: "See what happens" }).click();
  await page.getByRole("button", { name: "Show what happens next" }).click();
  await expect(page.getByText("2 of 5")).toBeVisible();
  await expect.poll(async () => page.evaluate(async () => {
    const db = await import("/src/learning/learning-db.ts");
    return (await db.loadProgress("idempotency")).revealedWatchSteps;
  })).toBe(2);
  await page.reload();
  await expect(page.getByText("2 of 5")).toBeVisible();
  await expect(page.getByText(drill.watch.steps[1]!)).toBeVisible();

  for (let i = 2; i < drill.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).click();
  }
  await page.getByRole("button", { name: "Try to fix it" }).click();
  await page.getByRole("button", { name: drill.fix.choices[0]!.text }).click();
  await expect.poll(async () => page.evaluate(async () => {
    const db = await import("/src/learning/learning-db.ts");
    return (await db.loadProgress("idempotency")).triedFixes;
  })).toEqual([0]);
  await page.reload();
  await expect(page.getByText("Doesn't work.", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: drill.fix.choices[1]!.text }).click();
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByTestId("lesson-explanation").fill(EXPLANATION);
  await expect.poll(async () => page.evaluate(async () => {
    const db = await import("/src/learning/learning-db.ts");
    return (await db.loadProgress("idempotency")).explanation;
  })).toBe(EXPLANATION);
  await page.reload();
  await expect(page.getByTestId("lesson-explanation")).toHaveValue(EXPLANATION);

  await page.getByRole("button", { name: "Check my answer" }).click();
  await page.getByRole("button", { name: "Try it somewhere new" }).click();
  await page.getByRole("button", { name: drill.apply.options[1]!.text }).click();
  await expect.poll(async () => page.evaluate(async () => {
    const db = await import("/src/learning/learning-db.ts");
    return (await db.loadProgress("idempotency")).applyPicks;
  })).toEqual([1]);
  await page.reload();
  await expect(page.getByText(drill.apply.options[1]!.reply)).toBeVisible();
});

test("saved backpressure progress still loads after drill fields exist", async ({ page }) => {
  await clearLearning(page);
  await page.goto("/concepts/backpressure");
  await page.evaluate(async () => {
    const db = await import("/src/learning/learning-db.ts");
    await db.saveProgress({
      conceptId: "backpressure",
      currentStep: 3,
      furthestStep: 3,
      guess: Array.from({ length: 61 }, () => 12),
      fixesFound: { limit: true, workers: false },
      explanation: "A bigger queue only makes the wait longer.",
      ideasChecked: true,
      tickedIdeas: ["piles-up"],
      review: null,
      ideaAskedAt: {},
    });
  });
  await page.reload();
  await expect(page.getByTestId("lesson-explanation")).toHaveValue("A bigger queue only makes the wait longer.");
  const stored = await page.evaluate(async () => {
    const db = await import("/src/learning/learning-db.ts");
    return db.loadProgress("backpressure");
  });
  expect(stored.fixesFound.limit).toBe(true);
  expect(stored.guess).toHaveLength(61);
});

test("a locked interview blocks lesson and reference URLs", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  await page.goto("/concepts/idempotency");
  await expect(page.getByTestId("concept-library-locked")).toBeVisible();
  await expect(page.getByTestId("lesson-step-heading")).toHaveCount(0);
  await page.goto("/concepts/idempotency/reference");
  await expect(page.getByTestId("concept-library-locked")).toBeVisible();
  await expect(page.getByTestId("concept-page")).toHaveCount(0);
});

test("a concept lesson fits a 390px screen without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/concepts/idempotency");
  await expect(page.getByTestId("lesson-step-heading")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "Fix", exact: true }).count();
});
