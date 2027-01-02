import { expect, test, type Page } from "@playwright/test";
import { addComponent as add } from "./add-component";

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 1258, height: 742 },
] as const;

const SCENARIOS = [
  {
    id: "document-processing",
    tests: ["dp-normal", "dp-peak", "dp-worker-fail"],
    build: buildDocuments,
  },
  {
    id: "campaign-generation",
    tests: ["cg-normal", "cg-peak", "cg-provider", "cg-f1", "cg-f2", "cg-f3", "cg-f4", "cg-f5", "cg-f6"],
    build: buildCampaign,
  },
  {
    id: "agent-monitor",
    tests: ["fm-normal", "fm-flood"],
    build: buildMonitor,
  },
] as const;

async function reset(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
}

async function connect(page: Page, fromLabel: string, toLabel: string) {
  await page.getByTestId(`node-${fromLabel}`).click();
  await page.getByTestId("connect-mode").click();
  await page.getByTestId(`node-${toLabel}`).click();
}

async function buildDocuments(page: Page) {
  await add(page, "client");
  await add(page, "api-gateway");
  await add(page, "message-queue");
  await add(page, "worker");
  await add(page, "postgres");
  await connect(page, "Client", "API gateway");
  await connect(page, "API gateway", "Message queue");
  await connect(page, "Message queue", "Background worker");
  await connect(page, "Background worker", "PostgreSQL");
}

async function buildCampaign(page: Page) {
  await add(page, "client");
  await add(page, "agent-harness");
  await add(page, "llm-provider");
  await add(page, "tool-execution");
  await connect(page, "Client", "Agent harness");
  await connect(page, "Agent harness", "LLM provider");
  await connect(page, "Agent harness", "Tool execution service");
}

async function buildMonitor(page: Page) {
  await add(page, "browser-client");
  await add(page, "react-app");
  await connect(page, "Browser client", "React application");
}

async function expectTableCellsInsideColumns(page: Page) {
  const table = page.locator("table").filter({ hasText: "Previous" }).first();
  await expect(table).toBeVisible();
  await table.scrollIntoViewIfNeeded();
  const overflow = await table.evaluate((element) => {
    const cells = [...element.querySelectorAll("th, td")];
    return cells.flatMap((cell) => {
      const bounds = cell.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(cell);
      return [...range.getClientRects()]
        .filter((rect) => rect.width > 0 && rect.height > 0)
        .filter((rect) => rect.left < bounds.left - 0.5 || rect.right > bounds.right + 0.5)
        .map((rect) => `${cell.textContent?.trim() ?? ""} extends ${Math.round(rect.right - bounds.right)}px past its column`);
    });
  });
  expect(overflow, overflow.join("; ")).toEqual([]);
}

for (const viewport of VIEWPORTS) {
  test(`evidence table cells stay inside their columns at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(viewport);
    for (const scenario of SCENARIOS) {
      await reset(page);
      await page.getByTestId(`start-${scenario.id}`).click();
      await scenario.build(page);
      for (const testId of scenario.tests) {
        await page.getByTestId(`run-${testId}`).click();
        await expect(page.getByTestId("test-outcome")).toBeVisible({ timeout: 20_000 });
        await expectTableCellsInsideColumns(page);
      }
    }
  });

  test(`locked interview evidence cells stay inside their columns at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await reset(page);
    await page.getByTestId("mode-interview").click();
    await page.getByTestId("start-campaign-generation").click();
    await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
    await buildCampaign(page);
    await page.getByTestId("run-cg-normal").click();
    await expect(page.getByTestId("test-outcome")).toContainText("Failed", { timeout: 20_000 });
    await expect(page.getByText("RAG retriever or Memory store or Vector database missing")).toBeVisible();
    await expect(page.getByText("The design is missing")).toHaveCount(0);
    await expect(page.getByText("ran out of tokens")).toHaveCount(0);
    await expectTableCellsInsideColumns(page);
  });
}
