import { CONSOLE_PASSWORD } from "./env";
import { expect, menuButton, test } from "./fixtures";

test.use({ storageState: { cookies: [], origins: [] } });

test("signs in only with the right password, then signs out", async ({ page, isMobile, consoleErrors }) => {
  await page.goto("/events");
  await expect(page).toHaveURL(/\/login\?next=%2Fevents/);

  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "not correct" })).toBeVisible();
  // The browser logs the expected 401.
  await expect.poll(() => consoleErrors.length).toBe(1);
  expect(consoleErrors.splice(0)[0]).toContain("401");

  await page.getByLabel("Password").fill(CONSOLE_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/events");

  if (isMobile) await menuButton(page).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/login");
});
