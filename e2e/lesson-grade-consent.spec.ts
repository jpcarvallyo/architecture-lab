import { expect, test, type Page } from "@playwright/test";
import { CONCEPT_DRILLS } from "../src/learning/concept-drills";

const DRILL_EXPLANATION = "A timeout means we do not know whether the charge happened, so a retry needs the same key.";
const BACKPRESSURE_EXPLANATION = "A bigger queue only makes the wait longer, so I would cap it and refuse extra work.";

async function watchGradeRequests(page: Page) {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/lesson-grade")) requests.push(`${request.method()} ${request.url()}`);
  });
  return requests;
}

async function clearStorage(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab-learning");
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
}

test("a drill sends no grading request while Model replies is off", async ({ page }) => {
  const drill = CONCEPT_DRILLS.find((item) => item.conceptId === "idempotency")!;
  const requests = await watchGradeRequests(page);
  await clearStorage(page);
  await page.goto("/concepts/idempotency");
  await page.getByRole("button", { name: drill.predict.options.find((option) => option.correct)!.text }).click();
  await page.getByRole("button", { name: "See what happens" }).click();
  for (let i = 1; i < drill.watch.steps.length; i += 1) {
    await page.getByRole("button", { name: "Show what happens next" }).click();
  }
  await page.getByRole("button", { name: "Try to fix it" }).click();
  await page.getByRole("button", { name: drill.fix.choices.find((choice) => choice.works)!.text }).click();
  await page.getByRole("button", { name: "Explain it" }).click();
  await page.getByTestId("lesson-explanation").fill(DRILL_EXPLANATION);
  const seen = requests.length;
  await page.getByRole("button", { name: "Check my answer" }).click();
  await expect(page.getByText("Did you say these?")).toBeVisible();
  expect(requests.filter((request) => request.startsWith("POST "))).toEqual([]);
  expect(requests.slice(seen)).toEqual([]);
});

test("Backpressure sends no grading request while Model replies is off", async ({ page }) => {
  const requests = await watchGradeRequests(page);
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
  const seen = requests.length;
  await page.getByRole("button", { name: "Check it against the key ideas" }).click();
  await expect(page.getByText("Did you get these across?")).toBeVisible();
  expect(requests.filter((request) => request.startsWith("POST "))).toEqual([]);
  expect(requests.slice(seen)).toEqual([]);
});
