import { expect, test } from "@playwright/test";
import { addComponent as add } from "./add-component";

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
  await page.locator(".react-flow__edge").nth(2).click();
  await page.getByRole("button", { name: "Mark async" }).click();

  await page.getByTestId("node-Background worker").click();
  const inspector = page.getByTestId("inspector-panel");
  await inspector.locator("label", { hasText: /^Capacity per replica/ }).locator("input").fill("200");
  await page.getByTestId("run-dp-peak").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Failed", { timeout: 20_000 });
  await expect(page.getByTestId("failed-check").first()).toBeVisible();

  await page.getByTestId("node-Background worker").click();
  for (let step = 0; step < 6; step += 1) {
    await inspector.getByRole("button", { name: "Increase replicas" }).click();
  }
  await inspector.locator("label", { hasText: /^Capacity per replica/ }).locator("input").fill("200");
  await page.getByTestId("run-dp-peak").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Passed", { timeout: 20_000 });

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

test("handles connect compatible components and reject a client-to-database edge", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("start-document-processing").click();
  await add(page, "client");
  await add(page, "api-gateway");
  await add(page, "postgres");
  await page.waitForTimeout(450);

  const source = page.getByTestId("handle-source-Client");
  const target = page.getByTestId("handle-target-API gateway");
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  if (!sourceBox || !targetBox) throw new Error("handles missing");
  await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);

  const attached = await page.evaluate(() => {
    const canvas = document.querySelector("[data-testid='architecture-canvas']")!.getBoundingClientRect();
    const style = document.querySelector(".react-flow__viewport")!.getAttribute("style") ?? "";
    const match = style.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)\s*scale\(([-\d.]+)\)/);
    if (!match) throw new Error("viewport transform missing");
    const tx = Number(match[1]);
    const ty = Number(match[2]);
    const scale = Number(match[3]);
    const toFlow = (x: number, y: number) => ({ x: (x - canvas.x - tx) / scale, y: (y - canvas.y - ty) / scale });
    const handleCenter = (testId: string) => {
      const rect = document.querySelector(`[data-testid='${testId}']`)!.getBoundingClientRect();
      return toFlow(rect.x + rect.width / 2, rect.y + rect.height / 2);
    };
    const path = document.querySelector(".react-flow__edge-path")!.getAttribute("d") ?? "";
    const numbers = [...path.matchAll(/-?\d+(?:\.\d+)?/g)].map((item) => Number(item[0]));
    const start = handleCenter("handle-source-Client");
    const end = handleCenter("handle-target-API gateway");
    return {
      startGap: Math.hypot(numbers[0]! - start.x, numbers[1]! - start.y),
      endGap: Math.hypot(numbers[numbers.length - 2]! - end.x, numbers[numbers.length - 1]! - end.y),
    };
  });
  expect(attached.startGap).toBeLessThan(8);
  expect(attached.endGap).toBeLessThan(8);

  await page.waitForTimeout(450);
  const blockedSource = await page.getByTestId("handle-source-Client").boundingBox();
  const blockedTarget = await page.getByTestId("handle-target-PostgreSQL").boundingBox();
  if (!blockedSource || !blockedTarget) throw new Error("handles missing");
  await page.mouse.move(blockedSource.x + blockedSource.width / 2, blockedSource.y + blockedSource.height / 2);
  await page.mouse.down();
  await page.mouse.move(blockedTarget.x + blockedTarget.width / 2, blockedTarget.y + blockedTarget.height / 2, { steps: 12 });
  await expect(page.getByTestId("connection-blocked")).toBeVisible();
  await expect(page.getByTestId("connection-blocked")).toContainText("Client cannot connect to PostgreSQL");
  await expect(page.getByTestId("connection-blocked")).toContainText("Client can connect to");
  await page.mouse.up();
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);

  await connect(page, "Client", "PostgreSQL");
  await expect(page.locator(".react-flow__edge")).toHaveCount(1);
  await expect(page.getByTestId("connect-notice")).toContainText("Client cannot connect to PostgreSQL");
  await expect(page.getByTestId("connect-notice")).toContainText("data store");
  await expect(page.getByTestId("connection-blocked")).toHaveCount(0);
});

test("plus button opens the component catalog and the side catalog is gone", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("start-agent-monitor").click();
  await expect(page.getByTestId("catalog-panel")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add component" })).toBeVisible();
  await page.getByTestId("add-component").click();
  await expect(page.getByTestId("add-component-dialog")).toBeVisible();
  await expect(page.getByTestId("add-component-dialog")).toContainText("Client");
  await expect(page.getByTestId("add-component-dialog")).toContainText("API gateway");
  await page.getByTestId("catalog-filter").fill("postgres");
  await expect(page.getByTestId("add-postgres")).toBeVisible();
  await expect(page.getByTestId("add-client")).toHaveCount(0);
  await page.getByTestId("add-postgres").click();
  await expect(page.getByTestId("add-component-dialog")).toHaveCount(0);
  await expect(page.getByTestId("node-PostgreSQL")).toBeVisible();
});

test("workspace sections resize and collapse", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
    localStorage.removeItem("architecture-lab-layout");
    localStorage.removeItem("architecture-lab-layout-v2");
    localStorage.removeItem("architecture-lab-layout-v3");
  });
  await page.reload();
  await page.getByTestId("start-document-processing").click();
  const requirements = page.getByTestId("requirements-panel");
  const before = await requirements.boundingBox();
  const handle = page.getByTestId("resize-left");
  const box = await handle.boundingBox();
  if (!before || !box) throw new Error("layout missing");
  await page.mouse.move(box.x + box.width / 2, box.y + 48);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 64, box.y + 48, { steps: 6 });
  await page.mouse.up();
  const after = await requirements.boundingBox();
  expect(after?.width ?? 0).toBeGreaterThan(before.width + 40);

  await page.getByTestId("simulation-panel").getByRole("button", { name: "Collapse" }).click();
  await expect(page.getByTestId("simulation-panel")).toHaveCount(0);
  await page.getByRole("button", { name: "Evidence", exact: true }).click();
  await expect(page.getByTestId("simulation-panel")).toBeVisible();
});

test("tutor and locked interview companions stay distinct across reload", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();

  await page.getByTestId("mode-tutor").click();
  await page.getByTestId("start-document-processing").click();
  await add(page, "worker");
  await page.getByTestId("assistant-input").fill("Does this make sense here?");
  await page.getByTestId("assistant-panel").getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("assistant-panel")).toContainText("Which requirement");
  await page.getByTestId("assistant-input").fill("I'm stuck, recommend what to add");
  await page.getByTestId("assistant-panel").getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("assistant-panel")).toContainText("Recommendation:");

  await page.getByRole("button", { name: "Dashboard" }).click();
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  await page.getByTestId("assistant-input").fill("add a queue");
  await page.getByTestId("assistant-panel").getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("node-Message queue")).toBeVisible();
  await page.getByTestId("assistant-input").fill("How would a staff engineer place the worker behind the client?");
  await page.getByTestId("assistant-panel").getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("assistant-panel")).toContainText("will not confirm a design");
  await expect(page.getByTestId("assistant-panel")).not.toContainText("Recommendation:");

  await page.reload();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  await page.getByRole("button", { name: "Dashboard" }).click();
  await expect(page.getByTestId("mode-tutor")).toBeDisabled();
  await page.getByRole("button", { name: "Return to attempt" }).click();

  await page.getByRole("button", { name: "More" }).click();
  await page.getByTestId("abandon-to-tutor").click();
  await page.getByTestId("confirm-abandon").click();
  await expect(page.getByTestId("session-mode")).toHaveText("tutor");
  await expect(page.getByTestId("node-Message queue")).toBeVisible();

  await page.getByText("Submit justification").click();
  await page.getByTestId("submit-interview").click();
  await expect(page.getByTestId("report-view")).toBeVisible();
  await expect(page.getByTestId("report-view")).toContainText("Assisted practice");
  await page.getByTestId("open-review").click();
  await expect(page.getByTestId("session-mode")).toHaveText("review");
  await page.getByTestId("assistant-input").fill("I'm stuck, recommend what to add");
  await page.getByTestId("assistant-panel").getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("assistant-panel")).toContainText("Recommendation:");
});

test("header hides Commands and Command-K still opens the palette", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Commands", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Progress", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Concepts", exact: true })).toBeVisible();
  await page.keyboard.press("Control+K");
  await expect(page.getByPlaceholder("Jump to a view or undo")).toBeVisible();
  await page.getByPlaceholder("Jump to a view or undo").fill("Progress");
  await page.getByRole("option", { name: "Progress" }).click();
  await expect(page.getByRole("heading", { name: "Progress" })).toBeVisible();
});

test("clean up arranges a scattered diagram and undo restores it", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("start-document-processing").click();
  await add(page, "client");
  await add(page, "worker");
  await add(page, "postgres");
  await page.getByTestId("node-Client").click();
  await page.getByTestId("connect-mode").click();
  await page.getByTestId("node-Background worker").click();
  await page.getByTestId("node-Background worker").click();
  await page.getByTestId("connect-mode").click();
  await page.getByTestId("node-PostgreSQL").click();
  const flowPosition = async (label: string) => page.getByTestId(`node-${label}`).evaluate((node) => {
    const wrapper = node.closest(".react-flow__node") as HTMLElement | null;
    return wrapper?.style.transform ?? "";
  });
  const before = await flowPosition("Client");
  await page.getByTestId("clean-up-diagram").click();
  await expect.poll(async () => {
    const client = await page.getByTestId("node-Client").boundingBox();
    const worker = await page.getByTestId("node-Background worker").boundingBox();
    const database = await page.getByTestId("node-PostgreSQL").boundingBox();
    if (!client || !worker || !database) return false;
    return client.x < worker.x && worker.x < database.x;
  }).toBe(true);
  await page.getByTestId("activity-summary").click();
  await expect(page.getByTestId("activity-entry")).toHaveCount(5);
  expect(await flowPosition("Client")).not.toBe(before);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => flowPosition("Client")).toBe(before);
});

test("canvas edits write a what-changed note and a temporary node mark", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("start-document-processing").click();
  await add(page, "worker");
  await page.getByTestId("activity-summary").click();
  await expect(page.getByTestId("activity-entry")).toContainText("What changed");
  await expect(page.getByTestId("activity-entry")).toContainText("Added Background worker");
  await expect(page.getByTestId("activity-entry")).toContainText("You");
  await expect(page.getByTestId("node-mark-Background worker")).toHaveText("New");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("activity-entry").last()).toContainText("Undo");
  await expect(page.getByTestId("node-Background worker")).toHaveCount(0);

  await page.getByRole("button", { name: "Dashboard" }).click();
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("suggested-prompts")).toContainText("What does the prompt require?");
  await expect(page.getByTestId("suggested-prompts")).not.toContainText("recommend");
});

async function startEditedPeak(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("start-document-processing").click();
  await add(page, "client");
  await add(page, "api-gateway");
  await add(page, "message-queue");
  await add(page, "worker");
  await add(page, "postgres");
  await connect(page, "Client", "API gateway");
  await connect(page, "API gateway", "Message queue");
  await connect(page, "Message queue", "Background worker");
  await connect(page, "Background worker", "PostgreSQL");
  await page.getByTestId("run-dp-peak").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Peak load");
  await page.getByTestId("node-Background worker").click();
  await page.getByTestId("inspector-panel").getByRole("button", { name: "Increase replicas" }).click();
  await page.getByTestId("inspector-panel").getByRole("button", { name: "Increase replicas" }).click();
  await expect(page.getByText("Peak load results are from rev")).toBeVisible();
}

test("stale top-bar submit can rerun public tests before submitting", async ({ page }) => {
  await startEditedPeak(page);
  await page.getByTestId("test-tab-dp-normal").click();
  await expect(page.getByTestId("unrun-selection")).toContainText("Normal load has not been run");
  await expect(page.getByTestId("test-outcome")).toHaveCount(0);
  await page.getByTestId("submit-top").click();
  await expect(page.getByTestId("stale-submit-dialog")).toBeVisible();
  await page.getByTestId("submit-run-then-submit").click();
  await expect(page.getByTestId("report-view")).toBeVisible();
});

test("stale evidence submit can submit the existing results as they are", async ({ page }) => {
  await startEditedPeak(page);
  await page.getByText("Submit justification").click();
  await page.getByTestId("submit-interview").click();
  await expect(page.getByTestId("stale-submit-dialog")).toBeVisible();
  await page.getByTestId("submit-as-is").click();
  await expect(page.getByTestId("report-view")).toBeVisible();
});

test("a public result is marked stale after the architecture changes", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("start-document-processing").click();
  await add(page, "client");
  await add(page, "api-gateway");
  await add(page, "message-queue");
  await add(page, "worker");
  await add(page, "postgres");
  await connect(page, "Client", "API gateway");
  await connect(page, "API gateway", "Message queue");
  await connect(page, "Message queue", "Background worker");
  await connect(page, "Background worker", "PostgreSQL");
  await page.getByTestId("run-dp-normal").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Normal load");
  await expect(page.getByTestId("result-stale")).toHaveCount(0);
  await page.getByTestId("node-Message queue").click();
  await page.getByTestId("remove-component").click();
  await expect(page.getByTestId("result-stale")).toBeVisible();
});

test("campaign workflow failure is visible before protections are added", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("start-campaign-generation").click();
  await add(page, "client");
  await add(page, "agent-harness");
  await add(page, "tool-execution");
  await connect(page, "Client", "Agent harness");
  await connect(page, "Agent harness", "Tool execution service");
  await page.getByTestId("run-cg-f5").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Failed");
  await expect(page.getByTestId("workflow-trace")).toContainText("unauthorized executions 1");
});
