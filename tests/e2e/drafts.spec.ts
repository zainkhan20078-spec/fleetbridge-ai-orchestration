import { deliver, deliverSample, expect, openDraft, test, trip, unique } from "./fixtures";

test("a delivered sample leaves a draft waiting", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Deliver sample" }).click();
  await page.getByRole("link", { name: "Review drafts" }).click();

  await expect(page).toHaveURL(/tab=waiting/);
  await expect(page.getByRole("navigation", { name: "Waiting list" })).toContainText("Mr. Marcus Whitcombe");
});

test("approving a draft records the decision", async ({ page, request }) => {
  await deliverSample(request);
  await page.goto("/outbox?tab=waiting");
  await page.getByRole("navigation", { name: "Waiting list" }).getByRole("link").first().click();
  await page.getByRole("button", { name: "Approve draft" }).click();

  const decision = page.getByRole("status", { name: "Decision" });
  await expect(decision.getByRole("heading", { name: "Approved" })).toBeVisible();
  await expect(decision).toContainText("has not been sent");
  await expect(page.getByRole("button", { name: "Approve draft" })).toHaveCount(0);

  await page.reload();
  await expect(decision.getByRole("heading", { name: "Approved" })).toBeVisible();
});

test("rejecting a draft needs a note", async ({ page, request }) => {
  await deliverSample(request);
  await page.goto("/outbox?tab=waiting");
  await page.getByRole("navigation", { name: "Waiting list" }).getByRole("link").first().click();

  await page.getByRole("button", { name: "Reject draft" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Add a note" })).toBeVisible();

  await page.getByRole("textbox", { name: "Note" }).fill("The pickup time is wrong.");
  await page.getByRole("button", { name: "Reject draft" }).click();

  const decision = page.getByRole("status", { name: "Decision" });
  await expect(decision.getByRole("heading", { name: "Rejected" })).toBeVisible();
  await expect(decision).toContainText("The pickup time is wrong.");
});

test("a withheld fare shows Fare to confirm and is marked in the list", async ({ page, request }, info) => {
  const name = `Faraway${unique(info)}`;
  await deliver(request, "Quote.Requested", trip(name, { dropoff_location: "12 Mesa Road, Pahrump, NV" }));

  await page.goto(`/outbox?tab=waiting&q=${name}`);
  const item = page.getByRole("navigation", { name: "Waiting list" }).getByRole("link").first();
  await expect(item).toContainText("Fare to confirm");
  await expect(item).toContainText("Quote");
  await expect(item).not.toContainText("$");
  await expect(item.getByText(/^Check (the fare|before you approve)$/)).toBeVisible();
});

test("the draft warning lists one problem per item", async ({ page, request }, info) => {
  const name = `Several${unique(info)}`;
  await deliver(
    request,
    "Reservation.Created",
    trip(name, { quoted_fare: 60, flight_number: "", corporate_account_id: "CORP-77" }),
  );
  await openDraft(page, "waiting", name);

  const warning = page.getByRole("group", { name: "Check before you approve" });
  await expect(warning.getByRole("listitem")).toHaveCount(2);
  await expect(warning.getByRole("listitem").filter({ hasText: "Dispatch quoted $60.00" })).toHaveCount(1);
  await expect(page.getByText("This letter says")).toHaveCount(0);
  await expect(warning).not.toContainText("terms apply");
  await expect(page.getByRole("main")).toContainText("Corporate account CORP-77 terms apply.");

  await page.goto(`/outbox?tab=waiting&q=${name}`);
  await expect(page.getByRole("navigation", { name: "Waiting list" })).toContainText("Booking request");
});

test("a draft opened by link is in view in the list", async ({ page, request, isMobile }, info) => {
  test.skip(isMobile, "A phone shows the letter without the list.");
  for (let index = 0; index < 8; index += 1) {
    await deliver(request, "Quote.Requested", trip(`Filler${unique(info)}x${index}`));
  }
  await page.goto("/outbox?tab=waiting");
  const links = page.getByRole("navigation", { name: "Waiting list" }).getByRole("link");
  const address = await links.last().getAttribute("href");
  await page.goto(address!);
  const current = page.getByRole("navigation", { name: "Waiting list" }).locator('[aria-current="true"]');
  await expect(current).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("a refused decision keeps its message and the typed note", async ({ page, request, consoleErrors }, info) => {
  const name = `Twice${unique(info)}`;
  await deliver(request, "Quote.Requested", trip(name));
  await openDraft(page, "waiting", name);
  const id = new URL(page.url()).searchParams.get("artifact");
  const first = await request.post(`/api/artifacts/${id}/review`, { data: { decision: "approved" } });
  expect(first.ok()).toBe(true);

  await page.getByRole("textbox", { name: "Note" }).fill("Wrong terminal in this one.");
  await page.getByRole("button", { name: "Reject draft" }).click();

  const decision = page.getByRole("status", { name: "Decision" });
  await expect(decision.getByRole("heading", { name: "Approved" })).toBeVisible();
  await expect(decision).toContainText("Someone else already decided on this draft.");
  await expect(decision).toContainText("Wrong terminal in this one.");
  // The browser logs the expected 409.
  await expect.poll(() => consoleErrors.length).toBe(1);
  expect(consoleErrors.splice(0)[0]).toContain("409");
});
