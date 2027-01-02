import { expect, test } from "@playwright/test";
import { addComponent as add } from "./add-component";

async function reset(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
}

async function connect(page: import("@playwright/test").Page, fromLabel: string, toLabel: string) {
  await page.getByTestId(`node-${fromLabel}`).click();
  await page.getByTestId("connect-mode").click();
  await page.getByTestId(`node-${toLabel}`).click();
}

async function buildSmallWorkers(page: import("@playwright/test").Page) {
  await add(page, "client");
  await add(page, "api-gateway");
  await add(page, "message-queue");
  await add(page, "worker");
  await add(page, "postgres");
  await connect(page, "Client", "API gateway");
  await connect(page, "API gateway", "Message queue");
  await connect(page, "Message queue", "Background worker");
  await connect(page, "Background worker", "PostgreSQL");
  await page.locator(".react-flow__edge").nth(2).click();
  await page.getByRole("button", { name: "Mark async" }).click();
  await page.getByTestId("node-Background worker").click();
  const inspector = page.getByTestId("inspector-panel");
  await inspector.locator("label", { hasText: /^Capacity per replica/ }).locator("input").fill("200");
}

test("interview hides diagnosis and restores it after assessment", async ({ page }) => {
  await reset(page);
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByText("Interview in progress")).toBeVisible();
  await expect(page.getByTestId("assistant-panel")).toContainText("Interviewer");
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  await buildSmallWorkers(page);
  await page.getByTestId("run-dp-peak").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Failed", { timeout: 20_000 });
  await expect(page.getByTestId("failed-check").first()).toBeVisible();
  await expect(page.getByTestId("failed-check").first()).not.toContainText("constraint missing");
  await expect(page.getByTestId("simulation-panel")).not.toContainText("Origin:");
  await expect(page.getByTestId("simulation-panel")).not.toContainText("over capacity");
  await expect(page.getByTestId("simulation-panel")).not.toContainText("can't keep up");
  await expect(page.getByTestId("simulation-panel")).not.toContainText("Work is waiting");
  await expect(page.getByTestId("node-Background worker")).not.toHaveAttribute("aria-label", /over capacity|down/);
  await expect(page.getByText("Database primary failure")).toHaveCount(0);
  await expect(page.getByText("Sustained overload")).toHaveCount(0);

  await page.getByTestId("submit-top").click();
  await expect(page.getByTestId("report-view")).toBeVisible();
  await expect(page.getByTestId("report-view")).toContainText("Database primary failure");
  await expect(page.getByTestId("report-view")).toContainText("independent assessment");
  await page.getByTestId("open-review").click();
  await page.getByTestId("run-dp-peak").click();
  await expect(page.getByTestId("failed-check").first()).toContainText("failure shows up", { timeout: 20_000 });
  await expect(page.getByTestId("simulation-panel")).toContainText("can't keep up");
  await expect(page.getByTestId("simulation-panel")).toContainText("Work is waiting");
});

test("invalid hidden-test selection stays unnamed before the report", async ({ page }) => {
  await reset(page);
  await page.getByTestId("start-document-processing").click();
  await buildSmallWorkers(page);
  await page.getByTestId("run-dp-peak").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Peak load");
  await expect(page.getByTestId("run-dp-primary")).toHaveCount(0);
  await expect(page.getByTestId("run-dp-overload")).toHaveCount(0);
  await expect(page.getByText("Database primary failure")).toHaveCount(0);
  await expect(page.getByText("Sustained overload")).toHaveCount(0);
  await expect(page.getByTestId("simulation-panel")).not.toContainText("Writes recover after failover");
  await expect(page.getByTestId("test-outcome")).toContainText("Peak load");
});

test("interview time can expire without submitting or unlocking", async ({ page }) => {
  await page.clock.install();
  await reset(page);
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("interview-timer")).toContainText("left");
  await page.clock.fastForward(61 * 60 * 1000);
  await expect(page.getByTestId("interview-timer")).toHaveText("Time is up");
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  await expect(page.getByTestId("report-view")).toHaveCount(0);
  await expect(page.getByTestId("submit-top")).toBeVisible();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByTestId("abandon-to-tutor").click();
  await page.getByTestId("confirm-abandon").click();
  await expect(page.getByTestId("session-mode")).toHaveText("tutor");
});

test("offline companion keeps interview restrictions", async ({ page }) => {
  await reset(page);
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("model-opt-in")).toHaveCount(0);
  await expect(page.getByTestId("assistant-panel")).toContainText("offline");
  await page.getByTestId("assistant-input").fill("How would a staff engineer place the worker behind the client?");
  await page.getByTestId("assistant-panel").getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("assistant-panel")).toContainText("will not confirm a design");
  await expect(page.getByTestId("assistant-panel")).not.toContainText("Recommendation:");
  await expect(page.getByRole("button", { name: "Show a hint" })).toHaveCount(0);
});

test("locked interview hides campaign workflow diagnostics until review", async ({ page }) => {
  await reset(page);
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-campaign-generation").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  await add(page, "client");
  await add(page, "agent-harness");
  await add(page, "tool-execution");
  await connect(page, "Client", "Agent harness");
  await connect(page, "Agent harness", "Tool execution service");
  await page.getByTestId("run-cg-f1").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Failed");
  await expect(page.getByTestId("evidence-metrics")).toBeVisible();
  await expect(page.getByTestId("failed-check").first()).toBeVisible();
  await expect(page.getByTestId("failed-check").first()).not.toContainText("constraint missing");
  await expect(page.getByTestId("workflow-trace")).toContainText("unauthorized executions");
  await expect(page.getByTestId("workflow-trace")).not.toContainText("No approval gate is configured");
  await expect(page.getByTestId("workflow-trace")).not.toContainText("Execution continued without a bound approval");
  await expect(page.getByTestId("workflow-trace")).not.toContainText("Crash left the operation without a lease");

  await page.getByTestId("submit-top").click();
  await expect(page.getByTestId("report-view")).toBeVisible();
  await page.getByTestId("open-review").click();
  await page.getByTestId("run-cg-f1").click();
  await expect(page.getByTestId("workflow-trace")).toContainText("No approval gate is configured");
  await expect(page.getByTestId("workflow-trace")).toContainText("Execution continued without a bound approval");
  await expect(page.getByTestId("workflow-trace")).toContainText("Crash left the operation without a lease");
});

test("home resumes an unfinished attempt and keeps mode navigation", async ({ page }) => {
  await reset(page);
  await page.getByTestId("mode-guided").click();
  await page.getByTestId("start-document-processing").click();
  await add(page, "worker");
  await page.getByRole("button", { name: "Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Architecture Lab" })).toBeVisible();
  await expect(page.getByTestId("resume-attempt")).toBeVisible();
  await page.getByTestId("resume-attempt").click();
  await expect(page.getByTestId("node-Background worker")).toBeVisible();
  await page.getByRole("button", { name: "Dashboard" }).click();
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-agent-monitor").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  await page.getByRole("button", { name: "Dashboard" }).click();
  await expect(page.getByTestId("mode-tutor")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Return to attempt" })).toBeVisible();
});
