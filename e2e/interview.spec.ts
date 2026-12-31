import { expect, test } from "@playwright/test";

async function add(page: import("@playwright/test").Page, type: string) {
  await page.getByTestId(`add-${type}`).click();
}

async function connect(page: import("@playwright/test").Page, fromLabel: string, toLabel: string) {
  await page.getByTestId(`node-${fromLabel}`).click();
  await page.getByTestId("connect-mode").click();
  await page.getByTestId(`node-${toLabel}`).click();
}

test("document processing interview loop survives reload", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("requirements-panel")).toBeVisible();

  await add(page, "client");
  await add(page, "api-gateway");
  await add(page, "message-queue");
  await add(page, "worker");
  await add(page, "postgres");

  await connect(page, "Client", "API gateway");
  await connect(page, "API gateway", "Message queue");
  await connect(page, "Message queue", "Background worker");
  await connect(page, "Background worker", "PostgreSQL");

  await page.getByTestId("node-Background worker").click();
  const inspector = page.getByTestId("inspector-panel");
  await inspector.locator("label", { hasText: /^replicas/ }).locator("input").fill("2");
  await inspector.locator("label", { hasText: /^capacityPerReplica/ }).locator("input").fill("200");
  await page.getByTestId("run-dp-peak").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Failed");
  await expect(page.getByTestId("failed-check").first()).toBeVisible();

  await page.getByTestId("node-Background worker").click();
  await inspector.locator("label", { hasText: /^replicas/ }).locator("input").fill("8");
  await inspector.locator("label", { hasText: /^capacityPerReplica/ }).locator("input").fill("200");
  await page.getByTestId("run-dp-peak").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Passed");

  const answers: Record<string, string> = {
    requirements: "Uploads must be accepted quickly and documents must finish processing without being lost.",
    constraints: "Worker capacity and database writes are the scarce resources under peak ingest.",
    choices: "A queue separates acceptance from processing, and workers scale to the peak arrival rate.",
    alternatives: "Synchronous processing would couple upload latency to document work and fail at peak.",
    tradeoffs: "The queue adds delay and operational visibility work in exchange for absorbing bursts.",
    evidence: "Peak load failed with two small workers and passed after the worker pool was scaled.",
    reconsider: "I would reconsider if queue delay stayed high after adding capacity.",
    unresolved: "Cross-region failover and poison-message handling still need a dedicated drill.",
  };
  await page.getByText("Submit justification").click();
  for (const [key, value] of Object.entries(answers)) {
    await page.getByTestId(`justify-${key}`).fill(value);
  }
  await page.getByTestId("submit-interview").click();
  await expect(page.getByTestId("report-view")).toBeVisible();
  await expect(page.getByTestId("overall-score")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Architecture Lab" })).toBeVisible();
  await expect(page.getByText("Completed")).toBeVisible();
});

test("campaign workflow failure is visible before protections are added", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("start-campaign-generation").click();
  await page.getByTestId("run-cg-f5").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Failed");
  await expect(page.getByTestId("workflow-trace")).toContainText("unauthorized executions 1");
});
