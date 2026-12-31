import { expect, test } from "@playwright/test";

test("concept URLs survive reload and follow back and forward", async ({ page }) => {
  await page.goto("/concepts");
  await expect(page.getByTestId("concept-library")).toBeVisible();
  await expect(page).toHaveURL(/\/concepts$/);

  await page.getByTestId("concept-open-backpressure").click();
  await expect(page.getByTestId("lesson-step-heading")).toBeVisible();
  await expect(page).toHaveURL(/\/concepts\/backpressure$/);
  await page.reload();
  await expect(page.getByTestId("lesson-step-heading")).toBeVisible();
  await expect(page).toHaveURL(/\/concepts\/backpressure$/);

  await page.getByTestId("lesson-reference").click();
  await expect(page.getByTestId("concept-page")).toBeVisible();
  await expect(page).toHaveURL(/\/concepts\/backpressure\/reference$/);
  await page.reload();
  await expect(page.getByTestId("concept-page")).toBeVisible();

  await page.goBack();
  await expect(page.getByTestId("lesson-step-heading")).toBeVisible();
  await expect(page).toHaveURL(/\/concepts\/backpressure$/);
  await page.goBack();
  await expect(page.getByTestId("concept-library")).toBeVisible();
  await page.goForward();
  await expect(page.getByTestId("lesson-step-heading")).toBeVisible();

  await page.getByRole("button", { name: "Concepts, distributed" }).click();
  await expect(page.getByTestId("concept-library")).toBeVisible();
  await page.getByRole("button", { name: "Dashboard" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("an unknown concept id shows the library", async ({ page }) => {
  await page.goto("/concepts/not-a-concept");
  await expect(page.getByTestId("concept-library")).toBeVisible();
  await expect(page.getByTestId("concept-page-error")).toHaveCount(0);
});

test("a concept URL does not open or unlock a locked interview", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");

  await page.goto("/concepts/backpressure");
  await expect(page.getByTestId("concept-library-locked")).toBeVisible();
  await expect(page.getByTestId("lesson-step-heading")).toHaveCount(0);
  await expect(page.getByTestId("session-mode")).toHaveCount(0);
  await page.getByRole("button", { name: "Return to attempt" }).click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  await expect(page).toHaveURL(/\/$/);
});
