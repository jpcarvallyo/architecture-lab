import { expect, test } from "@playwright/test";
import { addComponent } from "./add-component";

async function activityIds(page: import("@playwright/test").Page): Promise<string[]> {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("architecture-lab");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const attempts = await new Promise<Array<{ activity?: Array<{ id: string }> }>>((resolve, reject) => {
      const request = database.transaction("attempts").objectStore("attempts").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    return attempts.flatMap((attempt) => (attempt.activity ?? []).map((entry) => entry.id));
  });
}

test("activity identities stay unique across undo, redo, and reload", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    indexedDB.deleteDatabase("architecture-lab");
  });
  await page.reload();
  await page.getByTestId("start-document-processing").click();
  await addComponent(page, "worker");
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Redo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Redo" }).click();
  await page.getByTestId("activity-summary").click();
  await expect(page.getByTestId("activity-entry")).toHaveCount(5);
  const before = await activityIds(page);
  expect(before).toHaveLength(5);
  expect(new Set(before).size).toBe(5);
  await page.reload();
  await expect(page.getByTestId("node-Background worker")).toBeVisible();
  await page.getByTestId("activity-summary").click();
  const after = await activityIds(page);
  expect(after).toEqual(before);
  expect(new Set(after).size).toBe(5);
});
