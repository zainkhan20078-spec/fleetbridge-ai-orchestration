import type { Page } from "@playwright/test";
import { deliverSample, expect, test } from "./fixtures";

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const PAGES = [
  ["/", "Overview"],
  ["/outbox", "Drafts"],
  ["/operations", "Operations"],
  ["/events", "Events"],
  ["/workflows", "Workflows"],
  ["/knowledge", "Knowledge"],
  ["/architecture", "Architecture"],
];

test("no page scrolls sideways at 360px", async ({ page, request }) => {
  await deliverSample(request);
  await deliverSample(request, "invoice-escalation");
  await page.setViewportSize({ width: 360, height: 740 });

  for (const [path, heading] of PAGES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    expect(await overflow(page), path).toBeLessThanOrEqual(0);
  }

  await page.goto("/outbox?tab=waiting");
  await page.getByRole("navigation", { name: "Waiting list" }).getByRole("link").first().click();
  await expect(page.getByRole("button", { name: "Approve draft" })).toBeVisible();
  expect(await overflow(page), "open draft").toBeLessThanOrEqual(0);

  await page.goto("/events");
  await page.getByRole("list", { name: "Events" }).getByRole("link").first().click();
  await expect(page.getByRole("button", { name: "Replay event" })).toBeVisible();
  expect(await overflow(page), "event detail").toBeLessThanOrEqual(0);
});

test("an action result does not move the header buttons", async ({ page }) => {
  await page.goto("/");
  const buttons = [
    page.getByRole("button", { name: "Check overdue invoices" }).first(),
    page.locator("header button").nth(1),
  ];
  const positions = () => Promise.all(buttons.map(async (button) => (await button.boundingBox())?.x));
  const before = await positions();

  await page.getByRole("button", { name: "Run daily audit" }).click();
  await expect(page.locator("header").getByRole("status").filter({ hasText: "Daily audit complete" })).toBeVisible();

  expect(await positions()).toEqual(before);
});
