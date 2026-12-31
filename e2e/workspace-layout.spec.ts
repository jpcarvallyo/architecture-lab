import { expect, test, type Page } from "@playwright/test";
import { addComponent as add } from "./add-component";

async function openWorkspace(page: Page, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
    localStorage.removeItem("architecture-lab-layout");
    localStorage.removeItem("architecture-lab-layout-v2");
  });
  await page.reload();
  await page.getByTestId("start-document-processing").click();
  await expect(page.getByTestId("requirements-panel")).toBeVisible();
}

async function box(page: Page, testId: string) {
  const bounds = await page.getByTestId(testId).boundingBox();
  if (!bounds) throw new Error(`${testId} is not visible`);
  return bounds;
}

test("desktop layout places the assistant on the right and the inspector below the canvas", async ({ page }) => {
  await openWorkspace(page, { width: 1440, height: 900 });

  const requirements = await box(page, "requirements-panel");
  const canvas = await box(page, "canvas-section");
  const assistant = await box(page, "assistant-panel");
  const inspector = await box(page, "inspector-panel");
  const simulation = await box(page, "simulation-panel");

  expect(requirements.x + requirements.width).toBeLessThanOrEqual(canvas.x + 2);
  expect(canvas.x + canvas.width).toBeLessThanOrEqual(assistant.x + 2);
  expect(assistant.y).toBeLessThanOrEqual(canvas.y + 2);
  expect(assistant.y + assistant.height).toBeGreaterThanOrEqual(simulation.y + simulation.height - 2);
  expect(assistant.height).toBeGreaterThan(canvas.height);
  expect(inspector.y).toBeGreaterThanOrEqual(canvas.y + canvas.height - 2);
  expect(simulation.x).toBeGreaterThanOrEqual(inspector.x + inspector.width - 2);
  expect(inspector.x + inspector.width).toBeLessThanOrEqual(assistant.x + 2);
});

test("assistant conversation scrolls independently and keeps the composer at the bottom", async ({ page }) => {
  await openWorkspace(page, { width: 1440, height: 900 });
  const assistant = page.getByTestId("assistant-panel");
  const log = assistant.getByTestId("assistant-conversation");
  const composer = assistant.getByTestId("assistant-composer");
  await expect(log).toBeVisible();
  await expect(composer).toBeVisible();

  for (let index = 0; index < 8; index += 1) {
    await page.getByTestId("assistant-input").fill(`Question ${index}: does this placement fit the requirement?`);
    await composer.getByRole("button", { name: "Send" }).click();
    await expect(log).toContainText(`Question ${index}`);
  }

  const overflow = await log.evaluate((node) => node.scrollHeight - node.clientHeight);
  expect(overflow).toBeGreaterThan(24);
  await log.evaluate((node) => {
    node.scrollTop = 0;
  });
  expect(await log.evaluate((node) => node.scrollTop)).toBe(0);

  const panel = await box(page, "assistant-panel");
  const composerBox = await composer.boundingBox();
  const logBox = await log.boundingBox();
  if (!composerBox || !logBox) throw new Error("assistant regions missing");
  expect(composerBox.y).toBeGreaterThan(logBox.y + logBox.height - 2);
  expect(composerBox.y + composerBox.height).toBeGreaterThan(panel.y + panel.height - 28);
});

test("selecting a component or connection updates the inspector immediately", async ({ page }) => {
  await openWorkspace(page, { width: 1280, height: 800 });
  await add(page, "worker");
  await page.getByTestId("node-Background worker").click();
  await expect(page.getByTestId("inspector-panel")).toContainText("Background worker");

  await add(page, "client");
  await page.getByTestId("node-Client").click();
  await page.getByTestId("connect-mode").click();
  await page.getByTestId("node-Background worker").click();
  await page.locator(".react-flow__edge").first().click();
  await expect(page.getByTestId("inspector-panel")).toContainText("Connection");
});

test("collapse and resize keep conversation, selection, simulation, and architecture", async ({ page }) => {
  await openWorkspace(page, { width: 1440, height: 900 });
  await add(page, "worker");
  await page.getByTestId("node-Background worker").click();
  await page.getByTestId("assistant-input").fill("Does this placement fit the requirement?");
  await page.getByTestId("assistant-panel").getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("assistant-panel")).toContainText("Does this placement fit the requirement?");
  await page.getByTestId("run-dp-peak").click();
  await expect(page.getByTestId("test-outcome")).toBeVisible();

  const assistantBefore = await box(page, "assistant-panel");
  const handle = page.getByTestId("resize-assistant");
  const handleBox = await handle.boundingBox();
  if (!handleBox) throw new Error("assistant resize handle missing");
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + 80);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 - 48, handleBox.y + 80, { steps: 6 });
  await page.mouse.up();
  const assistantAfter = await box(page, "assistant-panel");
  expect(assistantAfter.width).toBeGreaterThan(assistantBefore.width + 24);

  await page.getByTestId("assistant-panel").getByRole("button", { name: "Collapse" }).click();
  await page.getByTestId("inspector-panel").getByRole("button", { name: "Collapse" }).click();
  await page.getByTestId("simulation-panel").getByRole("button", { name: "Collapse" }).click();
  await expect(page.getByTestId("node-Background worker")).toBeVisible();

  await page.getByRole("button", { name: "Assistant", exact: true }).click();
  await page.getByRole("button", { name: "Inspector", exact: true }).click();
  await page.getByRole("button", { name: "Simulation", exact: true }).click();

  await expect(page.getByTestId("assistant-panel")).toContainText("Does this placement fit the requirement?");
  await expect(page.getByTestId("inspector-panel")).toContainText("Background worker");
  await expect(page.getByTestId("test-outcome")).toBeVisible();
  await expect(page.getByTestId("node-Background worker")).toBeVisible();
});

test("narrow and mobile viewports still reach every workspace pane", async ({ page }) => {
  await openWorkspace(page, { width: 1024, height: 768 });
  await expect(page.getByTestId("assistant-panel")).toBeVisible();
  await expect(page.getByTestId("inspector-panel")).toBeVisible();
  await expect(page.getByTestId("simulation-panel")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "assistant", exact: true }).click();
  await expect(page.getByTestId("assistant-panel")).toBeVisible();
  await expect(page.getByTestId("assistant-input")).toBeVisible();
  await page.getByRole("button", { name: "inspector", exact: true }).click();
  await expect(page.getByTestId("inspector-panel")).toBeVisible();
  const mobileInspector = await box(page, "inspector-panel");
  expect(mobileInspector.width).toBeGreaterThan(320);
  expect(mobileInspector.height).toBeGreaterThan(420);
  await page.getByRole("button", { name: "simulation", exact: true }).click();
  await expect(page.getByTestId("simulation-panel")).toBeVisible();
  const mobileSimulation = await box(page, "simulation-panel");
  expect(mobileSimulation.width).toBeGreaterThan(320);
  expect(mobileSimulation.height).toBeGreaterThan(420);
  await page.getByRole("button", { name: "canvas", exact: true }).click();
  await expect(page.getByTestId("canvas-section")).toBeVisible();
});

test("resizing a panel does not re-render the architecture canvas", async ({ page }) => {
  await openWorkspace(page, { width: 1440, height: 900 });
  await add(page, "worker");
  const canvas = page.getByTestId("architecture-canvas");
  await expect(page.getByTestId("node-Background worker")).toBeVisible();
  await expect.poll(async () => canvas.getAttribute("data-canvas-renders")).not.toBeNull();
  const before = Number(await canvas.getAttribute("data-canvas-renders"));
  const handle = page.getByTestId("resize-left");
  const handleBox = await handle.boundingBox();
  if (!handleBox) throw new Error("left resize handle missing");
  await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + 48);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + handleBox.width / 2 + 48, handleBox.y + 48, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId("node-Background worker")).toBeVisible();
  expect(Number(await canvas.getAttribute("data-canvas-renders"))).toBe(before);
});

test("resized panels stay usable in the dark theme", async ({ page }) => {
  await openWorkspace(page, { width: 1440, height: 900 });
  if (!(await page.locator("html").evaluate((node) => node.classList.contains("dark")))) {
    await page.getByTestId("theme-toggle").click();
  }
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByTestId("assistant-panel")).toBeVisible();
  await expect(page.getByTestId("inspector-panel")).toBeVisible();
  const darkAssistant = await box(page, "assistant-panel");
  const darkCanvas = await box(page, "canvas-section");
  expect(darkAssistant.x).toBeGreaterThan(darkCanvas.x);

  await page.getByTestId("theme-toggle").click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect(page.getByTestId("assistant-panel")).toBeVisible();
  await expect(page.getByTestId("inspector-panel")).toBeVisible();
  const lightAssistant = await box(page, "assistant-panel");
  const lightCanvas = await box(page, "canvas-section");
  expect(lightAssistant.x).toBeGreaterThan(lightCanvas.x);
});
