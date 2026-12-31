/** Loading helpers shared by the pictures and the recordings. */
import type { Page } from "@playwright/test";
import { pause } from "./record";

/** Loaded, fonts in, and nothing left moving. */
export async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.evaluate("document.fonts.ready.then(() => true)");
  await pause(page, 600);
}

export async function visit(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await settle(page);
}
