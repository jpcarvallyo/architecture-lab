import { expect, test, type Page } from "@playwright/test";
import { CONCEPT_DRILLS } from "../src/learning/concept-drills";

const EXPLANATION = "A timeout means we do not know whether the charge happened, so a retry needs the same key.";

async function finishIdempotency(page: Page) {
  const drill = CONCEPT_DRILLS.find((item) => item.conceptId === "idempotency")!;
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab-learning");
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.goto("/concepts/idempotency");
  await page.getByRole("button", { name: drill.predict.options.find((option) => option.correct)!.text }).click();
  await page.getByRole("button", { name: "See what happens" }).click();
  for (let i = 1; i < drill.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).click();
  }
  await page.getByRole("button", { name: "Try to fix it" }).click();
  await page.getByRole("button", { name: drill.fix.choices.find((choice) => choice.works)!.text }).click();
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByTestId("lesson-explanation").fill(EXPLANATION);
  await page.getByRole("button", { name: "Check my answer" }).click();
  await page.getByRole("button", { name: "Try it somewhere new" }).click();
  await page.getByRole("button", { name: drill.apply.options.find((option) => option.correct)!.text }).click();
  await expect(page.getByRole("button", { name: "Next concept" })).toBeVisible();
}

function monthDay(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

test("finishing makes the concept due tomorrow, and Not quite brings it back the next day", async ({ page }) => {
  await finishIdempotency(page);
  await page.getByRole("button", { name: "Concepts, distributed systems" }).click();
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  await expect(page.getByTestId("concept-status-idempotency")).toHaveText(`Back on ${monthDay(tomorrow)}`);
  await expect(page.getByTestId("concept-review")).toHaveCount(0);

  await page.clock.install({ time: tomorrow });
  await page.reload();
  await expect(page.getByTestId("concept-status-idempotency")).toHaveText("Due today");
  await expect(page.getByTestId("concept-review")).toBeVisible();
  await page.getByTestId("concept-review-answer").fill("The provider needs the same key on every retry.");
  await page.getByRole("button", { name: "Show the answer" }).click();
  await expect(page.getByTestId("concept-review-key")).toBeVisible();
  await page.getByRole("button", { name: "Not quite" }).click();
  const dayAfter = new Date(tomorrow);
  dayAfter.setDate(dayAfter.getDate() + 1);
  await expect(page.getByTestId("concept-status-idempotency")).toHaveText(`Back on ${monthDay(dayAfter)}`);
});

test("a locked interview blocks the review library by URL", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  await page.goto("/concepts");
  await expect(page.getByTestId("concept-library-locked")).toBeVisible();
  await expect(page.getByTestId("concept-review")).toHaveCount(0);
});

test("the library fits a 390px screen without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/concepts");
  await expect(page.getByTestId("concept-library")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
