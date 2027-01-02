import { expect, test, type Page } from "@playwright/test";
import { addComponent } from "./add-component";

type StoredAttempt = {
  id: string;
  scenarioId: string;
  mode: string;
  abandonedAt?: string | null;
  interviewLocked?: boolean;
  architecture: { nodes: Array<{ label: string }> };
  activity?: Array<{ id: string; lines: Array<{ text: string }> }>;
};

async function storedAttempts(page: Page): Promise<StoredAttempt[]> {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("architecture-lab");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const attempts = await new Promise<StoredAttempt[]>((resolve, reject) => {
      const request = database.transaction("attempts").objectStore("attempts").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    return attempts;
  });
}

async function persistenceControl(page: Page) {
  await page.waitForFunction(() => Boolean((window as unknown as { __labPersistence?: unknown }).__labPersistence));
  return {
    async hold(attemptId: string) {
      await page.evaluate((id) => {
        (window as unknown as { __labPersistence: { hold: (attemptId: string) => void } }).__labPersistence.hold(id);
      }, attemptId);
    },
    async release() {
      await page.evaluate(() => {
        (window as unknown as { __labPersistence: { release: () => void } }).__labPersistence.release();
      });
    },
  };
}

async function openClean(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
}

test("a held attempt keeps its architecture and activity after another attempt opens", async ({ page }) => {
  await openClean(page);
  await page.getByTestId("mode-tutor").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("requirements-panel")).toBeVisible();
  const attemptA = (await storedAttempts(page)).find((attempt) => attempt.scenarioId === "document-processing");
  if (!attemptA) throw new Error("missing attempt A");
  const control = await persistenceControl(page);
  await control.hold(attemptA.id);
  await addComponent(page, "worker");
  await expect(page.getByTestId("node-Background worker")).toBeVisible();
  await addComponent(page, "redis-cache");
  await expect(page.getByTestId("node-Redis cache")).toBeVisible();
  await page.getByRole("button", { name: "Dashboard" }).click();
  await page.getByTestId("start-campaign-generation").click();
  await expect(page.getByTestId("requirements-panel")).toBeVisible();
  await control.release();
  await expect.poll(async () => {
    const saved = (await storedAttempts(page)).find((attempt) => attempt.id === attemptA.id);
    return saved?.architecture.nodes.map((node) => node.label).sort().join(",") ?? "";
  }).toContain("Background worker");
  await page.getByRole("button", { name: "Dashboard" }).click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("node-Background worker")).toBeVisible();
  await expect(page.getByTestId("node-Redis cache")).toBeVisible();
  await page.getByTestId("activity-summary").click();
  await expect(page.getByTestId("activity-entry").filter({ hasText: "Added Background worker" })).toHaveCount(1);
  await expect(page.getByTestId("activity-entry").filter({ hasText: "Added Redis cache" })).toHaveCount(1);
});

test("abandoning a held interview leaves the original attempt abandoned", async ({ page }) => {
  await openClean(page);
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  const original = (await storedAttempts(page)).find((attempt) => attempt.mode === "interview");
  if (!original) throw new Error("missing interview attempt");
  const control = await persistenceControl(page);
  await control.hold(original.id);
  await addComponent(page, "client");
  await page.getByRole("button", { name: "More" }).click();
  await page.getByTestId("abandon-to-tutor").click();
  await page.getByTestId("confirm-abandon").click();
  await control.release();
  await expect(page.getByTestId("session-mode")).toHaveText("tutor");
  await expect.poll(async () => {
    const saved = (await storedAttempts(page)).find((attempt) => attempt.id === original.id);
    return saved?.abandonedAt ?? "";
  }).not.toBe("");
  await page.reload();
  await expect(page.getByTestId("session-mode")).toHaveText("tutor");
  const restored = (await storedAttempts(page)).find((attempt) => attempt.id === original.id);
  expect(restored?.abandonedAt).toBeTruthy();
  await page.getByRole("button", { name: "Dashboard" }).click();
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  const reopened = (await storedAttempts(page)).find((attempt) => attempt.mode === "interview" && !attempt.abandonedAt);
  expect(reopened?.id).not.toBe(original.id);
});

test("abandoning while a companion reply is pending keeps the interview abandoned", async ({ page }) => {
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = 0;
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
    await route.fulfill({ json: { reply: "You should add a queue." } });
  });
  await openClean(page);
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await page.getByTestId("model-opt-in").check();
  const original = (await storedAttempts(page)).find((attempt) => attempt.mode === "interview");
  if (!original) throw new Error("missing interview attempt");
  const control = await persistenceControl(page);
  await control.hold(original.id);
  await page.getByTestId("assistant-input").fill("Describe the current graph");
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => started).toBe(1);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByTestId("abandon-to-tutor").click();
  await page.getByTestId("confirm-abandon").click();
  release?.();
  await control.release();
  await expect(page.getByTestId("session-mode")).toHaveText("tutor");
  await expect(page.getByTestId("assistant-panel")).not.toContainText("You should add a queue.");
  await expect.poll(async () => {
    const saved = (await storedAttempts(page)).find((attempt) => attempt.id === original.id);
    return saved?.abandonedAt ?? "";
  }).not.toBe("");
  await page.reload();
  await expect(page.getByTestId("session-mode")).toHaveText("tutor");
  const restored = (await storedAttempts(page)).find((attempt) => attempt.id === original.id);
  expect(restored?.abandonedAt).toBeTruthy();
});
