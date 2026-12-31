import type { Page } from "@playwright/test";

export async function addComponent(page: Page, type: string) {
  await page.getByTestId("add-component").click();
  await page.getByTestId(`add-${type}`).click();
  await page.getByTestId("add-component-dialog").waitFor({ state: "hidden" });
}
