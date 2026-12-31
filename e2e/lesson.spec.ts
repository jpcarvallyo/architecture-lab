import { expect, test, type Page } from "@playwright/test";

const EXPLANATION = "A bigger queue only makes the wait longer, so I would cap it and refuse extra work.";

async function openLesson(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab-learning");
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByRole("button", { name: "Concepts", exact: true }).click();
  await page.getByTestId("concept-open-backpressure").click();
  await expect(page.getByTestId("lesson-step-heading")).toBeVisible();
}

async function reachFix(page: Page) {
  await page.getByRole("button", { name: "Keeps climbing" }).click();
  await page.getByRole("button", { name: "Run it" }).click();
  await expect(page.getByRole("button", { name: "Now fix it" })).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Now fix it" }).click();
  await page.getByRole("button", { name: "240" }).click();
  await expect(page.getByText("Found: limit the queue. Costs you refused jobs.")).toBeVisible();
}

async function finishLesson(page: Page) {
  await reachFix(page);
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByTestId("lesson-explanation").fill(EXPLANATION);
  await page.getByRole("button", { name: "Check it against the key ideas" }).click();
  await page.getByRole("checkbox", { name: "Jobs arrive faster than they’re finished, so the extra work piles up." }).click();
  await page.getByRole("button", { name: "Try it somewhere new" }).click();
  await page.getByRole("button", { name: "Cap the pending list, pause intake when it’s full, and back off on retries" }).click();
  await expect(page.getByRole("heading", { name: "You’ll see backpressure again tomorrow." })).toBeVisible();
}

async function readStoredProgress(page: Page) {
  return page.evaluate(async () => {
    const db = await import("/src/learning/learning-db.ts");
    return db.loadProgress("backpressure");
  });
}

test("reloading mid-lesson keeps step, guess, fixes, explanation, and ticks", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByTestId("lesson-explanation").fill(EXPLANATION);
  await page.getByRole("button", { name: "Check it against the key ideas" }).click();
  await page.getByRole("checkbox", { name: "Jobs arrive faster than they’re finished, so the extra work piles up." }).click();

  const before = await readStoredProgress(page);
  expect(before.currentStep).toBe(3);
  expect(before.guess).toHaveLength(61);
  expect(before.fixesFound.limit).toBe(true);
  expect(before.explanation).toBe(EXPLANATION);
  expect(before.tickedIdeas).toContain("piles-up");

  await page.reload();
  await page.getByRole("button", { name: "Concepts", exact: true }).click();
  await page.getByTestId("concept-open-backpressure").click();
  await expect(page.getByTestId("lesson-step-heading")).toHaveText("A teammate says, “Just make the queue bigger.” What do you tell them?");
  await expect(page.getByTestId("lesson-explanation")).toHaveValue(EXPLANATION);
  await expect(page.getByRole("checkbox", { name: "Jobs arrive faster than they’re finished, so the extra work piles up." })).toBeChecked();

  const after = await readStoredProgress(page);
  expect(after.currentStep).toBe(3);
  expect(after.guess).toEqual(before.guess);
  expect(after.fixesFound).toEqual(before.fixesFound);
  expect(after.explanation).toBe(EXPLANATION);
  expect(after.tickedIdeas).toEqual(before.tickedIdeas);

  await page.getByRole("button", { name: "Fix", exact: true }).click();
  await expect(page.getByText("Found: limit the queue. Costs you refused jobs.")).toBeVisible();
});

test("learning-db keeps a session when storage is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = ((name: string, version?: number) => {
      if (name === "architecture-lab-learning") throw new Error("storage unavailable");
      return open(name, version);
    }) as typeof indexedDB.open;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Concepts", exact: true }).click();
  await page.getByTestId("concept-open-backpressure").click();
  await page.getByRole("button", { name: "Stays low" }).click();
  await expect(page.getByRole("button", { name: "Run it" })).toBeVisible();
  const stored = await page.evaluate(async () => {
    const db = await import("/src/learning/learning-db.ts");
    await db.saveProgress({
      conceptId: "backpressure",
      currentStep: 0,
      furthestStep: 0,
      guess: Array.from({ length: 61 }, () => 4),
      fixesFound: { limit: false, workers: false },
      explanation: "kept for this session",
      ideasChecked: false,
      tickedIdeas: [],
      review: null,
      ideaAskedAt: {},
    });
    return db.loadProgress("backpressure");
  });
  expect(stored.explanation).toBe("kept for this session");
  await page.getByRole("button", { name: "Run it" }).click();
  await expect(page.getByTestId("lesson-step-heading")).toHaveText("Watch the queue.");
});

test("finishing creates the first review and replay keeps it", async ({ page }) => {
  await openLesson(page);
  await finishLesson(page);
  const finished = await readStoredProgress(page);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dueOn = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
  expect(finished.review).toEqual({ step: 0, dueOn });
  const firstDue = finished.review?.dueOn;

  await page.getByRole("button", { name: "Concepts, distributed systems" }).click();
  await page.getByTestId("concept-open-backpressure").click();
  await expect(page.getByTestId("lesson-step-heading")).toHaveText("Work arrives faster than it gets done. What happens to the wait?");
  await expect(page.getByRole("button", { name: "Run it" })).toHaveCount(0);
  await expect(page.getByText("Press and drag from left to right")).toBeVisible();
  await page.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(page.getByTestId("lesson-explanation")).toHaveValue(EXPLANATION);

  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByRole("button", { name: "Cap the pending list, pause intake when it’s full, and back off on retries" }).click();
  const replayed = await readStoredProgress(page);
  expect(replayed.review).toEqual(finished.review);
  expect(replayed.review?.dueOn).toBe(firstDue);
  expect(replayed.explanation).toBe(EXPLANATION);
});

test("a locked interview blocks the lesson scenario link", async ({ page }) => {
  await openLesson(page);
  await finishLesson(page);
  await page.evaluate(async () => {
    const lab = await import("/src/store/lab-store.ts");
    lab.useLabStore.setState({ interviewLocked: true, reviewUnlocked: false, view: "concepts" });
  });
  await page.getByTestId("lesson-use-scenario").click();
  await expect(page.getByTestId("lesson-locked-notice")).toBeVisible();
  await expect(page.getByTestId("session-mode")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "You’ll see backpressure again tomorrow." })).toBeVisible();
});

test("the whole lesson works by keyboard with a shape guess", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openLesson(page);
  await page.getByRole("button", { name: "Keeps climbing" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Run it" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Now fix it" })).toBeVisible();
  await page.getByRole("button", { name: "Now fix it" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "240" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Explain it" }).focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("lesson-explanation").focus();
  await page.keyboard.type(EXPLANATION);
  await page.getByRole("button", { name: "Check it against the key ideas" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("checkbox", { name: "Jobs arrive faster than they’re finished, so the extra work piles up." }).focus();
  await page.keyboard.press(" ");
  await page.getByRole("button", { name: "Try it somewhere new" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Cap the pending list, pause intake when it’s full, and back off on retries" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "You’ll see backpressure again tomorrow." })).toBeVisible();
});

test("phone drawing works in Predict and later steps let the page scroll", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const page = await context.newPage();
  await openLesson(page);
  const chart = page.getByTestId("lesson-chart");
  await chart.scrollIntoViewIfNeeded();
  await expect(chart).toHaveCSS("touch-action", "none");
  const box = await chart.boundingBox();
  expect(box).toBeTruthy();
  await swipe(page, box!.x + 8, box!.y + box!.height - 12, box!.x + box!.width - 8, box!.y + 40);
  await expect(page.getByTestId("lesson-run-phone")).toBeVisible();

  await page.getByTestId("lesson-run-phone").click();
  await expect(page.getByRole("button", { name: "Now fix it" })).toBeVisible({ timeout: 10_000 });
  await expectChartLetsThePageScroll(page);
  await page.getByRole("button", { name: "Now fix it" }).click();
  await expectChartLetsThePageScroll(page);
  await context.close();
});

async function swipe(page: Page, fromX: number, fromY: number, toX: number, toY: number) {
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: fromX, y: fromY }] });
  for (let step = 1; step <= 8; step += 1) {
    const t = step / 8;
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: fromX + (toX - fromX) * t, y: fromY + (toY - fromY) * t }],
    });
  }
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
}

async function expectChartLetsThePageScroll(page: Page) {
  const chart = page.getByTestId("lesson-chart");
  await expect(chart).toHaveCSS("touch-action", "pan-y");
  await chart.evaluate((element) => element.scrollIntoView({ block: "center" }));
  await page.evaluate(() => {
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (window.scrollY > max - 80) window.scrollTo(0, Math.max(0, max - 160));
    if (window.scrollY < 40) window.scrollTo(0, Math.min(120, max));
  });
  const before = await page.evaluate(() => window.scrollY);
  const box = await chart.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.y + box!.height).toBeGreaterThan(0);
  expect(box!.y).toBeLessThan(844);
  const x = box!.x + box!.width / 2;
  const y = Math.min(box!.y + box!.height / 2, 760);
  await swipe(page, x, y, x, y - 180);
  await expect.poll(async () => page.evaluate(() => window.scrollY)).not.toBe(before);
}

test("Reference shows the full handbook and how to size the limit", async ({ page }) => {
  await openLesson(page);
  await page.getByTestId("lesson-reference").click();
  await expect(page.getByTestId("concept-size-limit")).toBeVisible();
  await expect(page.getByRole("heading", { name: "How to size the limit" })).toBeVisible();
  await expect(page.getByTestId("concept-page")).toBeVisible();
  await expect(page.getByTestId("concept-explanation")).toContainText("A consumer can finish only as much work per second as its capacity allows.");
  await expect(page.getByTestId("concept-explanation")).toContainText("Rule of thumb: if arrival rate stays above completion rate");
  await expect(page.getByTestId("concept-analogy")).toBeVisible();
  await expect(page.getByTestId("concept-visual")).toBeVisible();
  await expect(page.getByTestId("concept-when")).toBeVisible();
  await expect(page.getByTestId("concept-tradeoffs")).toBeVisible();
  await expect(page.getByTestId("concept-example")).toBeVisible();
  await expect(page.getByTestId("concept-takeaway")).toBeVisible();
  await expect(page.getByTestId("concept-related")).toBeVisible();
  const sizeBox = await page.getByTestId("concept-size-limit").boundingBox();
  const explanationBox = await page.getByTestId("concept-explanation").boundingBox();
  expect(sizeBox && explanationBox && sizeBox.y < explanationBox.y).toBeTruthy();
});

test("a related link opens the backpressure lesson", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Concepts", exact: true }).click();
  await page.getByTestId("concept-open-isolation").click();
  await page.getByTestId("concept-related-backpressure").click();
  await expect(page.getByTestId("lesson-step-heading")).toHaveText("Work arrives faster than it gets done. What happens to the wait?");
  await expect(page.getByTestId("lesson-reference")).toBeVisible();
});

test("the whole lesson works by mouse", async ({ page }) => {
  await openLesson(page);
  await finishLesson(page);
});

test("leaving Watch or the lesson stops playback before it finishes", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await openLesson(page);
  await page.getByRole("button", { name: "Keeps climbing" }).click();
  await page.getByRole("button", { name: "Run it" }).click();
  await expect(page.getByText(/at \d+ s/)).toBeVisible();
  await page.getByRole("button", { name: "Predict", exact: true }).click();
  await page.waitForTimeout(4500);
  await page.getByRole("button", { name: "Watch", exact: true }).click();
  await expect(page.getByRole("button", { name: "Now fix it" })).toHaveCount(0);
  await expect(page.getByText(/at \d+ s/)).toBeVisible();

  await page.getByRole("button", { name: "Concepts, distributed systems" }).click();
  await expect(page.getByTestId("concept-open-backpressure")).toBeVisible();
  await page.waitForTimeout(4500);
  expect(pageErrors).toEqual([]);
  await page.getByTestId("concept-open-backpressure").click();
  await expect(page.getByTestId("lesson-step-heading")).toHaveText("Watch the queue.");
  await expect(page.getByRole("button", { name: "Now fix it" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Now fix it" })).toBeVisible({ timeout: 10_000 });
});
