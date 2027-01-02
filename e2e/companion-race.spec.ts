import { expect, test, type Page } from "@playwright/test";
import { addComponent } from "./add-component";

async function mockCompanion(page: Page, reply: string) {
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = 0;
  let finished = 0;
  await page.route("**/api/companion/status", async (route) => {
    await route.fulfill({ json: { configured: true, authorized: true } });
  });
  await page.route("**/api/companion", async (route) => {
    if (route.request().method() !== "POST") {
      await route.fallback();
      return;
    }
    started += 1;
    await held;
    await route.fulfill({ json: { reply } });
    finished += 1;
  });
  return {
    async waitForRequests(count: number) {
      await expect.poll(() => started).toBe(count);
    },
    async waitForFinished(count: number) {
      await expect.poll(() => finished).toBe(count);
    },
    release() {
      release?.();
    },
  };
}

async function openTutor(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("mode-tutor").click();
  await page.getByTestId("start-document-processing").click();
  await page.getByTestId("model-opt-in").check();
}

test("a pending model reply does not overwrite a newer graph change", async ({ page }) => {
  const companion = await mockCompanion(page, "Which requirement does this placement serve?");
  await openTutor(page);
  await page.getByTestId("assistant-input").fill("Does this placement fit the requirement?");
  await page.getByRole("button", { name: "Send" }).click();
  await companion.waitForRequests(1);
  await addComponent(page, "worker");
  companion.release();
  await expect(page.getByTestId("assistant-panel")).toContainText("Which requirement does this placement serve?");
  await expect(page.getByTestId("node-Background worker")).toBeVisible();
  await page.getByTestId("activity-summary").click();
  await expect(page.getByTestId("activity-entry")).toContainText("Added Background worker");
  await page.reload();
  await expect(page.getByTestId("node-Background worker")).toBeVisible();
  await page.getByTestId("activity-summary").click();
  await expect(page.getByTestId("activity-entry")).toContainText("Added Background worker");
  await expect(page.getByTestId("assistant-panel")).toContainText("Which requirement does this placement serve?");
});

test("concurrent companion replies both land without changing the graph", async ({ page }) => {
  const companion = await mockCompanion(page, "What evidence would show that?");
  await openTutor(page);
  await page.getByTestId("assistant-input").fill("Does this placement fit the requirement?");
  await page.getByRole("button", { name: "Send" }).click();
  await companion.waitForRequests(1);
  await page.getByTestId("assistant-input").fill("What should I inspect next?");
  await page.getByRole("button", { name: "Send" }).click();
  await companion.waitForRequests(2);
  companion.release();
  await expect(page.getByTestId("assistant-panel")).toContainText("What evidence would show that?");
  await expect(page.getByTestId("assistant-panel").getByText("What evidence would show that?")).toHaveCount(2);
  await expect(page.getByTestId("canvas-section").locator(".react-flow__node")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("assistant-panel").getByText("What evidence would show that?")).toHaveCount(2);
  await expect(page.getByTestId("canvas-section").locator(".react-flow__node")).toHaveCount(0);
  await expect(page.getByTestId("activity-entry")).toHaveCount(0);
});

test("a stale reply does not enter a newly started attempt", async ({ page }) => {
  const companion = await mockCompanion(page, "Stale reply from the previous attempt.");
  await openTutor(page);
  await page.getByTestId("assistant-input").fill("Does this placement fit the requirement?");
  await page.getByRole("button", { name: "Send" }).click();
  await companion.waitForRequests(1);
  await page.getByRole("button", { name: "Dashboard" }).click();
  await page.getByTestId("start-campaign-generation").click();
  const settled = page.waitForResponse((response) => response.url().includes("/api/companion") && response.request().method() === "POST");
  companion.release();
  await settled;
  await companion.waitForFinished(1);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByTestId("assistant-panel")).not.toContainText("Stale reply from the previous attempt.");
  await expect(page.getByTestId("activity-entry")).toHaveCount(0);
});

test("a stale reply does not enter a later attempt or unlock the interview", async ({ page }) => {
  const companion = await mockCompanion(page, "You should add a queue.");
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await page.getByTestId("model-opt-in").check();
  await page.getByTestId("assistant-input").fill("Describe the current graph");
  await page.getByRole("button", { name: "Send" }).click();
  await companion.waitForRequests(1);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByTestId("abandon-to-tutor").click();
  await page.getByTestId("confirm-abandon").click();
  await expect(page.getByTestId("session-mode")).toHaveText("tutor");
  const settled = page.waitForResponse((response) => response.url().includes("/api/companion") && response.request().method() === "POST");
  companion.release();
  await settled;
  await companion.waitForFinished(1);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByTestId("assistant-panel")).not.toContainText("You should add a queue.");
  await expect(page.getByTestId("assistant-panel")).not.toContainText("add a queue");
  await page.reload();
  await expect(page.getByTestId("session-mode")).toHaveText("tutor");
  await expect(page.getByTestId("assistant-panel")).not.toContainText("You should add a queue.");
  await page.getByRole("button", { name: "Dashboard" }).click();
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
});
