import { expect, test, type Page } from "@playwright/test";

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
}

async function openTutor(page: Page) {
  await page.getByTestId("lesson-tutor-toggle").click();
  await expect(page.getByTestId("lesson-tutor")).toBeVisible();
}

function companionPosts(page: Page) {
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/api/companion")) posts.push(request.url());
  });
  return posts;
}

test("why answers keep their stamp after the limit changes", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await page.getByRole("button", { name: "960" }).click();
  await openTutor(page);
  await page.getByRole("button", { name: "Why isn’t this fixed?" }).click();
  const first = page.getByRole("log", { name: "Tutor conversation" }).locator("article").first();
  await expect(first).toContainText("With 3 workers, limit 960");
  const firstAnswer = await first.locator("p").nth(2).innerText();
  await page.getByRole("button", { name: "240" }).click();
  await page.getByRole("button", { name: "Why did this work?" }).click();
  const articles = page.getByRole("log", { name: "Tutor conversation" }).locator("article");
  await expect(articles).toHaveCount(2);
  await expect(articles.nth(0)).toContainText("With 3 workers, limit 960");
  await expect(articles.nth(0).locator("p").nth(2)).toHaveText(firstAnswer);
  await expect(articles.nth(1)).toContainText("With 3 workers, limit 240");
  const secondAnswer = await articles.nth(1).locator("p").nth(2).innerText();
  expect(secondAnswer).not.toBe(firstAnswer);
});

test("Show me it breaking again sets the limit to 480", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await page.getByRole("button", { name: "240" }).click();
  await openTutor(page);
  await page.getByRole("button", { name: "Why did this work?" }).click();
  await page.getByRole("button", { name: "Show me it breaking again" }).click();
  await expect(page.getByRole("button", { name: "240" })).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("tutor-show-try").click();
  await expect(page.getByRole("button", { name: "480" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("chart-axis-label").filter({ hasText: "4 s" })).toBeVisible();
  await page.getByTestId("lesson-settings-undo").click();
  await expect(page.getByRole("button", { name: "240" })).toHaveAttribute("aria-pressed", "true");
});

test("a show action goes stale after the settings change", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await page.getByRole("button", { name: "240" }).click();
  await openTutor(page);
  await page.getByRole("button", { name: "Why did this work?" }).click();
  await page.getByRole("button", { name: "960" }).click();
  await expect(page.getByText("Show me it breaking again is stale because the settings changed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Show me it breaking again" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "960" })).toHaveAttribute("aria-pressed", "true");
});

test("returning to the earlier settings does not revive a stale show action", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await page.getByRole("button", { name: "240" }).click();
  await openTutor(page);
  await page.getByRole("button", { name: "Why did this work?" }).click();
  await page.getByRole("button", { name: "960" }).click();
  await page.getByRole("button", { name: "240" }).click();
  await expect(page.getByText("Show me it breaking again is stale because the settings changed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Show me it breaking again" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "240" })).toHaveAttribute("aria-pressed", "true");
});

test("Try previews the setting the show action will change", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await page.getByRole("button", { name: "240" }).click();
  await openTutor(page);
  await page.getByRole("button", { name: "Why did this work?" }).click();
  await page.getByRole("button", { name: "Show me it breaking again" }).click();
  await expect(page.getByTestId("tutor-show-preview")).toContainText("limit 480");
  await expect(page.getByRole("button", { name: "240" })).toHaveAttribute("aria-pressed", "true");
});

test("the learner still earns a discovery, and a tutor Try does not remove it", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  for (let step = 0; step < 7; step += 1) await page.getByRole("button", { name: "More workers" }).click();
  await expect(page.getByText("Found: add workers.")).toBeVisible();
  await openTutor(page);
  await page.getByRole("button", { name: "Why did this work?" }).click();
  await page.getByRole("button", { name: "Show me 9 workers" }).click();
  await page.getByTestId("tutor-show-try").click();
  await expect(page.getByText("Found: add workers.")).toBeVisible();
  await page.getByTestId("lesson-settings-undo").click();
  await expect(page.getByText("Found: add workers.")).toBeVisible();
});

test("the learner still earns a discovery by setting the limit", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await page.getByRole("button", { name: "240" }).click();
  await expect(page.getByText("Found: limit the queue.")).toBeVisible();
});

test("a tutor Try does not award a discovery the learner has not found", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await openTutor(page);
  await page.getByRole("button", { name: "Why isn’t this fixed?" }).click();
  await page.getByRole("button", { name: "Why not just make the queue bigger?" }).click();
  await page.getByRole("button", { name: "Show me a limit of 960" }).click();
  await expect(page.getByTestId("tutor-show-preview")).toContainText("limit 960");
  await page.getByTestId("tutor-show-try").click();
  await expect(page.getByRole("button", { name: "960" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Found: limit the queue.")).toHaveCount(0);
  await page.getByRole("button", { name: "240" }).click();
  await expect(page.getByText("Found: limit the queue.")).toBeVisible();
});

test("a Fix answer is hidden after the learner returns to Predict", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await page.getByRole("button", { name: "960" }).click();
  await openTutor(page);
  await page.getByRole("button", { name: "Why isn’t this fixed?" }).click();
  await expect(page.getByRole("log", { name: "Tutor conversation" })).toContainText("8 s");
  await page.getByRole("button", { name: "Predict" }).click();
  await expect(page.getByRole("log", { name: "Tutor conversation" })).not.toContainText("8 s");
  await expect(page.getByRole("log", { name: "Tutor conversation" })).toContainText("hidden");
});

test("Fix sends no model request for an unknown question", async ({ page }) => {
  const posts = companionPosts(page);
  await openLesson(page);
  await reachFix(page);
  await openTutor(page);
  await page.getByTestId("lesson-tutor-input").fill("who invented queues?");
  await page.getByTestId("lesson-tutor-ask").click();
  await expect(page.getByText("I can’t answer that one without a model connected.")).toBeVisible();
  expect(posts).toEqual([]);
});

test("Predict built-in answers do not contain the result", async ({ page }) => {
  await openLesson(page);
  await openTutor(page);
  await page.getByRole("button", { name: "Will it level off?" }).click();
  await page.getByRole("button", { name: "How do I read this chart?" }).click();
  const log = page.getByRole("log", { name: "Tutor conversation" });
  await expect(log).not.toContainText("16,800");
  await expect(log).not.toContainText("2 min 20 s");
  await expect(log).not.toContainText("keeps climbing");
});

test("an unknown question offline shows the miss text and sends no request", async ({ page }) => {
  const posts = companionPosts(page);
  await openLesson(page);
  await reachFix(page);
  await openTutor(page);
  await page.getByTestId("lesson-tutor-input").fill("who invented queues?");
  await page.getByTestId("lesson-tutor-ask").click();
  await expect(page.getByText("I can’t answer that one without a model connected.")).toBeVisible();
  expect(posts).toEqual([]);
});

test("Predict sends no model request for an unknown question", async ({ page }) => {
  const posts = companionPosts(page);
  await openLesson(page);
  await openTutor(page);
  await page.getByTestId("lesson-tutor-input").fill("who invented queues?");
  await page.getByTestId("lesson-tutor-ask").click();
  await expect(page.getByText("I can’t answer that one without a model connected.")).toBeVisible();
  expect(posts).toEqual([]);
});

test("a locked interview shows no tutor and sends no request", async ({ page }) => {
  const posts = companionPosts(page);
  await openLesson(page);
  await expect(page.getByTestId("lesson-tutor-toggle")).toBeVisible();
  await page.evaluate(async () => {
    const lab = await import("/src/store/lab-store.ts");
    lab.useLabStore.setState({ interviewLocked: true, reviewUnlocked: false, view: "concepts" });
  });
  await expect(page.getByTestId("lesson-tutor-toggle")).toHaveCount(0);
  await expect(page.getByTestId("lesson-tutor")).toHaveCount(0);
  expect(posts).toEqual([]);
});

test("the handbook tutor answers from library text and has no show button", async ({ page }) => {
  await page.goto("/concepts/isolation/reference");
  await expect(page.getByTestId("concept-page")).toBeVisible();
  await page.getByTestId("concept-tutor-toggle").click();
  await expect(page.getByTestId("lesson-tutor")).toBeVisible();
  await expect(page.getByText("On screen: Isolation")).toBeVisible();
  await page.getByRole("button", { name: "What problem does this solve?" }).click();
  await expect(page.getByRole("log", { name: "Tutor conversation" })).toContainText("What problem does this solve?");
  await expect(page.getByRole("button", { name: /Show me/ })).toHaveCount(0);
});

test("the backpressure Reference view includes the handbook tutor", async ({ page }) => {
  await openLesson(page);
  await page.getByTestId("lesson-reference").click();
  await expect(page.getByTestId("concept-page")).toBeVisible();
  await page.getByTestId("concept-tutor-toggle").click();
  await expect(page.getByText("On screen: Backpressure")).toBeVisible();
  await page.getByRole("button", { name: "Give me an everyday example" }).click();
  await expect(page.getByRole("log", { name: "Tutor conversation" })).toContainText("A kitchen has four burners.");
});

test("locking and unlocking the interview does not revive a tutor proposal", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await page.getByRole("button", { name: "240" }).click();
  await openTutor(page);
  await page.getByRole("button", { name: "Why did this work?" }).click();
  await page.evaluate(async () => {
    const lab = await import("/src/store/lab-store.ts");
    lab.useLabStore.setState({ interviewLocked: true, reviewUnlocked: false, view: "concepts" });
  });
  await expect(page.getByTestId("lesson-tutor")).toHaveCount(0);
  await page.evaluate(async () => {
    const lab = await import("/src/store/lab-store.ts");
    lab.useLabStore.setState({ interviewLocked: false, reviewUnlocked: false, view: "concepts" });
  });
  await openTutor(page);
  await expect(page.getByText("Show me it breaking again is stale because the settings changed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Show me it breaking again" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "240" })).toHaveAttribute("aria-pressed", "true");
});

test("leaving for Reference and coming back does not revive a tutor proposal", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await page.getByRole("button", { name: "240" }).click();
  await openTutor(page);
  await page.getByRole("button", { name: "Why did this work?" }).click();
  await page.getByTestId("lesson-reference").click();
  await expect(page.getByTestId("concept-page")).toBeVisible();
  await page.getByRole("button", { name: "Back to the lesson" }).click();
  if (await page.getByTestId("lesson-tutor").count() === 0) await openTutor(page);
  await expect(page.getByText("Show me it breaking again is stale because the settings changed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Show me it breaking again" })).toHaveCount(0);
});

test("restarting Watch hides the finished-minute tutor answer", async ({ page }) => {
  await openLesson(page);
  await page.getByRole("button", { name: "Keeps climbing" }).click();
  await page.getByRole("button", { name: "Run it" }).click();
  await expect(page.getByRole("button", { name: "Now fix it" })).toBeVisible({ timeout: 10_000 });
  await openTutor(page);
  await page.getByRole("button", { name: "Why does it keep climbing?" }).click();
  await expect(page.getByRole("log", { name: "Tutor conversation" })).toContainText("16,800");
  await page.getByRole("button", { name: "Predict" }).click();
  await page.getByRole("button", { name: "Watch" }).click();
  await expect(page.getByRole("log", { name: "Tutor conversation" })).not.toContainText("16,800");
  await expect(page.getByRole("log", { name: "Tutor conversation" })).not.toContainText("2 min 20 s");
  await expect(page.getByRole("log", { name: "Tutor conversation" })).toContainText("hidden");
});

test("burst retries with no extra completed work say fresh arrivals are 60/s", async ({ page }) => {
  await openLesson(page);
  await reachFix(page);
  await page.getByRole("button", { name: "Fewer workers" }).click();
  await page.getByRole("button", { name: "Fewer workers" }).click();
  await page.getByRole("button", { name: "120" }).click();
  await page.getByRole("button", { name: "10 s burst, then 60/s" }).click();
  await page.getByRole("checkbox", { name: /Refused jobs try again/ }).click();
  await openTutor(page);
  await page.getByRole("button", { name: "Why do retries add attempts?" }).click();
  const log = page.getByRole("log", { name: "Tutor conversation" });
  await expect(log).toContainText("60/s");
  await expect(log).not.toContainText("400/s");
});

test("the tutor works by keyboard and stays on a 390px screen without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLesson(page);
  await reachFix(page);
  await page.getByTestId("lesson-tutor-toggle").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("lesson-tutor")).toBeVisible();
  await expect(page.getByTestId("lesson-tutor-sheet")).toHaveCount(0);
  const chart = page.getByTestId("lesson-chart");
  const tutor = page.getByTestId("lesson-tutor");
  const chartBox = await chart.boundingBox();
  const tutorBox = await tutor.boundingBox();
  expect(chartBox && tutorBox && tutorBox.y >= chartBox.y + chartBox.height - 1).toBeTruthy();
  await expect(chart).toBeVisible();
  await page.getByRole("button", { name: "Why isn’t this fixed?" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("log", { name: "Tutor conversation" })).toContainText("Why isn’t this fixed?");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("lesson-tutor")).toHaveCount(0);
  await expect(page.getByTestId("lesson-tutor-toggle")).toBeFocused();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
