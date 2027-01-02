import { expect, test, type Page } from "@playwright/test";

async function openLab(page: Page, viewport = { width: 1440, height: 900 }) {
  await page.setViewportSize(viewport);
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
    localStorage.removeItem("architecture-lab-layout");
    localStorage.removeItem("architecture-lab-layout-v2");
    localStorage.removeItem("architecture-lab-layout-v3");
  });
  await page.reload();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("simulation-panel")).toBeVisible();
}

async function box(page: Page, testId: string) {
  const found = await page.getByTestId(testId).boundingBox();
  if (!found) throw new Error(`${testId} is missing`);
  return found;
}

test("lower divider follows a drag, arrow keys, reload, and double click", async ({ page }) => {
  await openLab(page);
  const openingEvidence = await box(page, "simulation-panel");
  expect(openingEvidence.height).toBeGreaterThan(410);
  expect(openingEvidence.height).toBeLessThan(436);
  const openingY = (await box(page, "resize-bottom")).y;

  const handle = await box(page, "resize-bottom");
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 - 72, { steps: 8 });
  await page.mouse.up();
  const draggedY = (await box(page, "resize-bottom")).y;
  expect(draggedY).toBeLessThan(openingY - 60);
  expect(draggedY).toBeGreaterThan(openingY - 84);
  expect((await box(page, "canvas-section")).height).toBeGreaterThanOrEqual(160);

  await page.getByTestId("resize-bottom").focus();
  await page.keyboard.press("ArrowDown");
  const keyedY = (await box(page, "resize-bottom")).y;
  expect(keyedY).toBeGreaterThan(draggedY + 8);

  await page.reload();
  await expect(page.getByTestId("simulation-panel")).toBeVisible();
  const reloadedY = (await box(page, "resize-bottom")).y;
  expect(Math.abs(reloadedY - keyedY)).toBeLessThan(3);

  await page.getByTestId("resize-bottom").dblclick();
  const resetEvidence = await box(page, "simulation-panel");
  const resetY = (await box(page, "resize-bottom")).y;
  expect(resetEvidence.height).toBeGreaterThan(410);
  expect(resetEvidence.height).toBeLessThan(436);
  expect(Math.abs(resetY - openingY)).toBeLessThan(3);
});

test("an old saved height opens the evidence panel at a usable size", async ({ page }) => {
  await openLab(page);
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("architecture-lab-layout-v3") ?? "{}") as { bottom?: number };
    saved.bottom = 300;
    localStorage.setItem("architecture-lab-layout-v3", JSON.stringify(saved));
  });
  await page.reload();
  await expect(page.getByTestId("simulation-panel")).toBeVisible();
  expect((await box(page, "simulation-panel")).height).toBeGreaterThan(290);
  expect((await box(page, "simulation-panel")).height).toBeLessThan(310);

  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("architecture-lab-layout-v3") ?? "{}") as { bottom?: number };
    saved.bottom = 4000;
    localStorage.setItem("architecture-lab-layout-v3", JSON.stringify(saved));
  });
  await page.reload();
  await expect(page.getByTestId("simulation-panel")).toBeVisible();
  const evidence = await box(page, "simulation-panel");
  const canvas = await box(page, "canvas-section");
  expect(evidence.height).toBeGreaterThanOrEqual(160);
  expect(evidence.height).toBeLessThan(800);
  expect(canvas.height).toBeGreaterThanOrEqual(160);
  expect(evidence.y + evidence.height).toBeLessThanOrEqual(900);

  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("architecture-lab-layout-v3") ?? "{}") as { bottom?: number };
    saved.bottom = 12;
    localStorage.setItem("architecture-lab-layout-v3", JSON.stringify(saved));
  });
  await page.reload();
  await expect(page.getByTestId("simulation-panel")).toBeVisible();
  expect((await box(page, "simulation-panel")).height).toBeGreaterThanOrEqual(160);
  expect((await box(page, "canvas-section")).height).toBeGreaterThanOrEqual(160);
});

test("a short window keeps the canvas usable while the lower divider moves", async ({ page }) => {
  await openLab(page, { width: 1280, height: 520 });
  const handle = await box(page, "resize-bottom");
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, 60, { steps: 8 });
  await page.mouse.up();
  expect((await box(page, "resize-bottom")).y).toBeLessThan(handle.y - 20);
  expect((await box(page, "canvas-section")).height).toBeGreaterThanOrEqual(160);
  expect((await box(page, "simulation-panel")).height).toBeGreaterThanOrEqual(160);

  const raised = await box(page, "resize-bottom");
  await page.mouse.move(raised.x + raised.width / 2, raised.y + raised.height / 2);
  await page.mouse.down();
  await page.mouse.move(raised.x + raised.width / 2, 500, { steps: 8 });
  await page.mouse.up();
  expect((await box(page, "resize-bottom")).y).toBeGreaterThan(raised.y + 20);
  expect((await box(page, "canvas-section")).height).toBeGreaterThanOrEqual(160);
  expect((await box(page, "simulation-panel")).height).toBeGreaterThanOrEqual(160);
});

test("all three dividers expose values and move with arrow keys", async ({ page }) => {
  await openLab(page);
  for (const testId of ["resize-left", "resize-bottom", "resize-companion"]) {
    const divider = page.getByTestId(testId);
    await expect(divider).toHaveAttribute("aria-valuenow", /\d+/);
    await expect(divider).toHaveAttribute("aria-valuemin", /\d+/);
    await expect(divider).toHaveAttribute("aria-valuemax", /\d+/);
    const now = Number(await divider.getAttribute("aria-valuenow"));
    const min = Number(await divider.getAttribute("aria-valuemin"));
    const max = Number(await divider.getAttribute("aria-valuemax"));
    expect(now).toBeGreaterThanOrEqual(min);
    expect(now).toBeLessThanOrEqual(max);
  }

  const leftBefore = (await box(page, "resize-left")).x;
  await page.getByTestId("resize-left").focus();
  await page.keyboard.press("ArrowRight");
  expect((await box(page, "resize-left")).x).toBeGreaterThan(leftBefore + 8);

  const bottomBefore = (await box(page, "resize-bottom")).y;
  await page.getByTestId("resize-bottom").focus();
  await page.keyboard.press("ArrowUp");
  expect((await box(page, "resize-bottom")).y).toBeLessThan(bottomBefore - 8);

  const companionBefore = (await box(page, "resize-companion")).x;
  await page.getByTestId("resize-companion").focus();
  await page.keyboard.press("ArrowLeft");
  expect((await box(page, "resize-companion")).x).toBeLessThan(companionBefore - 8);
});

test("evidence still collapses and reopens, and a phone layout stays unchanged", async ({ page }) => {
  await openLab(page);
  await page.getByTestId("simulation-panel").getByRole("button", { name: "Collapse" }).click();
  await expect(page.getByTestId("simulation-panel")).toHaveCount(0);
  await page.getByRole("button", { name: "Evidence", exact: true }).click();
  await expect(page.getByTestId("simulation-panel")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Evidence", exact: true }).click();
  await expect(page.getByTestId("simulation-panel")).toBeVisible();
  await expect(page.getByTestId("resize-bottom")).toHaveCount(0);
  const evidence = await box(page, "simulation-panel");
  expect(evidence.height).toBeGreaterThan(400);
});
