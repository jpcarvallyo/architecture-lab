import { expect, test } from "@playwright/test";

const CONCEPTS = [
  "backpressure",
  "idempotency",
  "consistency",
  "availability",
  "sharding",
  "replication",
  "caching",
  "isolation",
  "observability",
  "durable-execution",
  "context-management",
  "semantic-retrieval",
  "tool-authorization",
  "evaluation-loops",
  "react-rendering",
  "state-subscriptions",
  "streaming",
  "browser-performance",
] as const;

async function openLibrary(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Concepts", exact: true }).click();
  await expect(page.getByTestId("concept-library")).toBeVisible();
}

async function expectHandbook(page: import("@playwright/test").Page) {
  await expect(page.getByTestId("concept-page")).toBeVisible();
  await expect(page.getByTestId("concept-explanation")).toBeVisible();
  await expect(page.getByTestId("concept-analogy")).toBeVisible();
  await expect(page.getByTestId("concept-visual")).toBeVisible();
  await expect(page.getByTestId("concept-visual").locator("svg")).toBeVisible();
  await expect(page.getByTestId("concept-when")).toBeVisible();
  await expect(page.getByTestId("concept-tradeoffs")).toBeVisible();
  await expect(page.getByTestId("concept-example")).toBeVisible();
  await expect(page.getByTestId("concept-takeaway")).toBeVisible();
  await expect(page.getByTestId("concept-related")).toBeVisible();
}

test("every concept opens a complete handbook page", async ({ page }) => {
  await openLibrary(page);
  for (const id of CONCEPTS) {
    await page.getByTestId(`concept-open-${id}`).click();
    await page.getByTestId("lesson-reference").click();
    await expectHandbook(page);
    await page.getByRole("button", { name: "Concept library" }).click();
    await expect(page.getByTestId("concept-library")).toBeVisible();
  }
});

test("related concept links open the named library entry", async ({ page }) => {
  await openLibrary(page);
  await page.getByTestId("concept-open-backpressure").click();
  await page.getByTestId("lesson-reference").click();
  await expect(page.getByRole("heading", { name: "Backpressure" })).toBeVisible();
  await page.getByTestId("concept-related-isolation").click();
  await expect(page.getByTestId("lesson-step-heading")).toBeVisible();
  await page.getByTestId("lesson-reference").click();
  await expect(page.getByRole("heading", { name: "Isolation" })).toBeVisible();
  await expectHandbook(page);
});

test("concept pages remain usable at mobile width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLibrary(page);
  await page.getByTestId("concept-open-browser-performance").click();
  await expect(page.getByTestId("lesson-step-heading")).toBeVisible();
  await page.getByTestId("lesson-reference").click();
  await expectHandbook(page);
  await expect(page.getByRole("heading", { name: "Browser performance" })).toBeVisible();
});

test("a locked interview cannot open handbook pages", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  await page.getByRole("button", { name: "Dashboard" }).click();
  await page.getByRole("button", { name: "Concepts", exact: true }).click();
  await expect(page.getByTestId("concept-library-locked")).toBeVisible();
  await expect(page.getByTestId("concept-open-backpressure")).toHaveCount(0);
});
