import { deliverSample, expect, menuButton, test } from "./fixtures";

test("the command menu works from the keyboard", async ({ page, isMobile }) => {
  await page.goto("/");
  if (isMobile) await menuButton(page).click();
  const opener = page.getByRole("button", { name: "Search or jump to" });
  await opener.focus();
  await page.keyboard.press("Control+k");

  const input = page.getByRole("combobox", { name: "Search pages, actions and drafts" });
  await expect(input).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(input).toBeHidden();
  await expect(opener).toBeFocused();

  await page.keyboard.press("Control+k");
  await input.fill("o");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("listbox").getByRole("option", { selected: true })).toContainText("Drafts");
  await input.fill("events");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/events");
  await expect(page.getByRole("heading", { level: 1, name: "Events" })).toBeVisible();
});

test("filters survive a reload", async ({ page, request }) => {
  const bad = await request.post("/api/webhooks/limo-anywhere", {
    data: { event_type: "Quote.Requested", event_id: `evt_e2e_${Date.now()}`, payload: { passenger_name: "Mr. Owen Hale" } },
  });
  expect(bad.status()).toBe(422);
  await deliverSample(request);

  await page.goto("/events");
  const status = page.getByRole("combobox", { name: "Status" });
  const search = page.getByRole("searchbox", { name: "Search" });
  await status.selectOption("failed");
  await search.fill("Owen Hale");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/status=failed/);
  await page.reload();

  await expect(status).toHaveValue("failed");
  await expect(search).toHaveValue("Owen Hale");
  const shown = (text: string) => page.getByRole("main").getByText(text, { exact: true }).filter({ visible: true });
  await expect(shown("Failed").first()).toBeVisible();
  await expect(shown("Processed")).toHaveCount(0);

  await page.goto("/outbox?tab=all");
  await page.getByRole("searchbox", { name: "Search drafts" }).fill("Whitcombe");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/q=Whitcombe/);
  await page.reload();
  await expect(page.getByRole("searchbox", { name: "Search drafts" })).toHaveValue("Whitcombe");
  await expect(page.getByRole("navigation", { name: "All list" })).toContainText("Whitcombe");
});

test("the mobile menu opens, navigates and closes", async ({ page, isMobile }) => {
  test.skip(!isMobile, "The sidebar is always open on a wide screen.");
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav).toBeHidden();

  await menuButton(page).click();
  await nav.getByRole("link", { name: "Operations" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Operations" })).toBeVisible();
  await expect(nav).toBeHidden();
});
