import { expect, test, type Page } from "@playwright/test";

async function reset(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
}

async function ask(page: Page, message: string) {
  await page.getByTestId("assistant-input").fill(message);
  await page.getByTestId("assistant-panel").getByRole("button", { name: "Send" }).click();
}

async function undo(page: Page) {
  await page.getByRole("button", { name: "Undo" }).click();
}

test("chat can add, connect, remove, and set replicas, and undo reverses each change", async ({ page }) => {
  await reset(page);
  await page.getByTestId("start-document-processing").click();

  await ask(page, "Add a client");
  await expect(page.getByTestId("node-Client")).toBeVisible();
  await ask(page, "Add an API gateway");
  await expect(page.getByTestId("node-API gateway")).toBeVisible();
  await undo(page);
  await expect(page.getByTestId("node-API gateway")).toHaveCount(0);
  await expect(page.getByTestId("node-Client")).toBeVisible();

  await ask(page, "Add an API gateway");
  await ask(page, "Connect Client to API gateway");
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await undo(page);
  await expect(page.locator(".react-flow__edge")).toHaveCount(0);
  await expect(page.getByTestId("node-Client")).toBeVisible();
  await expect(page.getByTestId("node-API gateway")).toBeVisible();

  await ask(page, "Add a queue");
  await expect(page.getByTestId("node-Message queue")).toBeVisible();
  await ask(page, "Remove Message queue");
  await expect(page.getByTestId("node-Message queue")).toHaveCount(0);
  await undo(page);
  await expect(page.getByTestId("node-Message queue")).toBeVisible();

  await ask(page, "Add a worker");
  await expect(page.getByTestId("node-Background worker")).toBeVisible();
  await ask(page, "Set 4 replicas on Background worker");
  await page.getByTestId("node-Background worker").click();
  await expect(page.locator('[data-testid$="-replicas"]')).toHaveText("4");
  await undo(page);
  await page.getByTestId("node-Background worker").click();
  await expect(page.locator('[data-testid$="-replicas"]')).toHaveText("2");
});

test("a vague chat request leaves the architecture unchanged", async ({ page }) => {
  await reset(page);
  await page.getByTestId("start-document-processing").click();
  await ask(page, "Add a worker");
  await expect(page.getByTestId("node-Background worker")).toBeVisible();

  await ask(page, "Make this more reliable");
  await expect(page.getByTestId("node-Background worker")).toBeVisible();
  await expect(page.getByTestId("node-Message queue")).toHaveCount(0);
  await page.getByTestId("node-Background worker").click();
  await expect(page.locator('[data-testid$="-replicas"]')).toHaveText("2");

  await ask(page, "Add a queue or a worker");
  await expect(page.getByTestId("node-Message queue")).toHaveCount(0);
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
});

test("a locked interview applies only an exactly named change", async ({ page }) => {
  await reset(page);
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");

  await ask(page, "What should I add?");
  await expect(page.getByTestId("assistant-panel")).toContainText("will not confirm a design");
  await expect(page.locator(".react-flow__node")).toHaveCount(0);

  await ask(page, "Set 4 replicas");
  await expect(page.locator(".react-flow__node")).toHaveCount(0);

  await ask(page, "Add a queue and a worker");
  await expect(page.locator(".react-flow__node")).toHaveCount(0);

  await ask(page, "add a queue");
  await expect(page.getByTestId("node-Message queue")).toBeVisible();
  await expect(page.locator(".react-flow__node")).toHaveCount(1);
  await expect(page.getByTestId("assistant-panel")).not.toContainText("Recommendation:");
});
