import { expect, test, type Page } from "@playwright/test";
import { addComponent as add } from "./add-component";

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

async function buildWorkers(page: Page) {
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

async function expectNodesInsideCanvas(page: Page) {
  const canvas = page.getByTestId("architecture-canvas");
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(400);
  const canvasBox = await canvas.boundingBox();
  if (!canvasBox) throw new Error("canvas");
  const nodes = page.locator(".react-flow__node");
  const count = await nodes.count();
  expect(count).toBeGreaterThan(0);
  const boxes: Array<{ x: number; y: number; width: number; height: number; label: string }> = [];
  for (let index = 0; index < count; index += 1) {
    const node = nodes.nth(index);
    const box = await node.boundingBox();
    if (!box) throw new Error("node box");
    const label = (await node.getAttribute("data-id")) ?? String(index);
    expect(box.x).toBeGreaterThanOrEqual(canvasBox.x + 16);
    expect(box.y).toBeGreaterThanOrEqual(canvasBox.y + 16);
    expect(box.x + box.width).toBeLessThanOrEqual(canvasBox.x + canvasBox.width - 16);
    expect(box.y + box.height).toBeLessThanOrEqual(canvasBox.y + canvasBox.height - 16);
    boxes.push({ ...box, label });
    const clipped = await node.evaluate((element) => {
      const host = element.querySelector<HTMLElement>("[data-testid^='node-']") ?? element;
      const hostBox = host.getBoundingClientRect();
      const texts = [...host.querySelectorAll<HTMLElement>("span, div")].filter((item) => item.childElementCount === 0 && (item.textContent ?? "").trim() !== "");
      return texts.some((item) => {
        const style = getComputedStyle(item);
        const hidden = style.overflowX !== "visible" || style.overflowY !== "visible" || style.textOverflow === "ellipsis";
        if (hidden && (item.scrollWidth > item.clientWidth + 1 || item.scrollHeight > item.clientHeight + 1)) return true;
        const range = document.createRange();
        range.selectNodeContents(item);
        return [...range.getClientRects()].some((rect) => (
          rect.left < hostBox.left - 1
          || rect.right > hostBox.right + 1
          || rect.top < hostBox.top - 1
          || rect.bottom > hostBox.bottom + 1
        ));
      });
    });
    expect(clipped, `clipped text on ${label}`).toBe(false);
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      const overlap = a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
      expect(overlap, `${a.label} overlaps ${b.label}`).toBe(false);
    }
  }
}

test("clean up keeps every node inside the canvas in guided mode", async ({ page }) => {
  await page.setViewportSize({ width: 1258, height: 742 });
  await reset(page);
  await page.getByTestId("mode-guided").click();
  await page.getByTestId("start-document-processing").click();
  await buildWorkers(page);
  await page.getByTestId("clean-up-diagram").click();
  await expectNodesInsideCanvas(page);
});

test("clean up keeps every node inside the canvas in a locked interview", async ({ page }) => {
  await page.setViewportSize({ width: 1258, height: 742 });
  await reset(page);
  await page.getByTestId("mode-interview").click();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("session-mode")).toHaveText("interview locked");
  await buildWorkers(page);
  await page.getByTestId("clean-up-diagram").click();
  await expectNodesInsideCanvas(page);
});

test("the selected test tab survives a reload", async ({ page }) => {
  await reset(page);
  await page.getByTestId("start-document-processing").click();
  await buildWorkers(page);
  await page.getByTestId("run-dp-normal").click();
  await expect(page.getByTestId("test-outcome")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("run-dp-peak").click();
  await expect(page.getByTestId("test-tab-dp-peak")).toHaveAttribute("aria-pressed", "true", { timeout: 20_000 });
  await page.getByTestId("test-tab-dp-normal").click();
  await expect(page.getByTestId("test-tab-dp-normal")).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByTestId("test-outcome")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("test-tab-dp-normal")).toHaveAttribute("aria-pressed", "true");
});

test("an unrun selected public test stays selected after reload", async ({ page }) => {
  await reset(page);
  await page.getByTestId("start-document-processing").click();
  await buildWorkers(page);
  await page.getByTestId("run-dp-normal").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Normal load");
  await page.getByTestId("test-tab-dp-peak").click();
  await expect(page.getByTestId("test-tab-dp-peak")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("unrun-selection")).toContainText("Peak load has not been run");
  await expect(page.getByTestId("test-outcome")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("test-tab-dp-peak")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("unrun-selection")).toContainText("Peak load has not been run");
  await expect(page.getByTestId("test-outcome")).toHaveCount(0);
  await expect(page.getByText("Normal load holds")).toHaveCount(0);
});
