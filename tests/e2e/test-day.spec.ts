import type { APIRequestContext, Page, TestInfo } from "@playwright/test";
import { expect, test } from "./fixtures";

/** Both projects share one server, so every record needs its own name. */
const unique = (info: TestInfo) => `${info.project.name}${Date.now()}`;

const send = (request: APIRequestContext, event_type: string, payload: Record<string, unknown>) =>
  request.post("/api/webhooks/limo-anywhere", {
    data: { event_type, event_id: `evt_${event_type}_${Date.now()}_${Math.random()}`, payload },
  });

async function deliver(request: APIRequestContext, type: string, payload: Record<string, unknown>) {
  expect((await send(request, type, payload)).ok()).toBe(true);
}

const trip = (passenger: string, extra: Record<string, unknown> = {}) => ({
  passenger_name: `Mr. ${passenger}`,
  passenger_email: "guest@example.com",
  pickup_datetime: new Date(Date.now() + 72 * 3600_000).toISOString(),
  pickup_location: "Harry Reid International Airport, Terminal 3",
  dropoff_location: "Wynn Las Vegas",
  vehicle_type_requested: "Sedan",
  quoted_fare: 135.6,
  flight_number: "DL1042",
  ...extra,
});

const invoice = (id: string, extra: Record<string, unknown> = {}) => ({
  billing_contact_email: "accounts@day-test.example",
  corporate_name: `Account ${id}`,
  invoice_number: `INV-${id}`,
  invoice_id: `INV-${id}`,
  balance_due: 420,
  days_past_due: 45,
  ...extra,
});

async function openDraft(page: Page, tab: string, q: string) {
  await page.goto(`/outbox?tab=${tab}&q=${q}`);
  await page.getByRole("navigation", { name: / list$/ }).getByRole("link").first().click();
  await expect(page).toHaveURL(/artifact=/);
}

test("a cancelled booking's letter closes and Operations shows it", async ({ page, request }, info) => {
  const name = `Cancel${unique(info)}`;
  await deliver(request, "Reservation.Created", trip(name, { reservation_id: name }));
  await deliver(request, "Reservation.Cancelled", { reservation_id: name });

  await openDraft(page, "rejected", name);
  const decision = page.getByRole("status", { name: "Decision" });
  await expect(decision.getByRole("heading", { name: "Closed automatically" })).toBeVisible();
  await expect(decision).toContainText("the trip was cancelled");

  await page.goto("/operations");
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row.getByText("Cancelled", { exact: true })).toBeVisible();
});

test("an approved letter for a cancelled trip says to tell the customer", async ({ page, request }, info) => {
  const name = `Late${unique(info)}`;
  await deliver(request, "Reservation.Created", trip(name, { reservation_id: name }));
  await openDraft(page, "waiting", name);
  await page.getByRole("button", { name: "Approve draft" }).click();
  await expect(page.getByRole("status", { name: "Decision" })).toContainText("Approved");

  await deliver(request, "Reservation.Cancelled", { reservation_id: name });
  await page.reload();
  await expect(page.getByText("This trip was cancelled after the letter was approved.")).toBeVisible();
});

test("a rejected reminder can be drafted again from Operations", async ({ page, request }, info) => {
  const id = unique(info);
  await deliver(request, "Invoice.PastDue", invoice(id));
  await openDraft(page, "waiting", `INV-${id}`);
  await page.getByRole("textbox", { name: "Note" }).fill("The tone is too sharp.");
  await page.getByRole("button", { name: "Reject draft" }).click();
  await expect(page.getByRole("status", { name: "Decision" })).toContainText("Rejected");
  await expect(page.getByRole("button", { name: "Draft new reminder" })).toBeVisible();

  await page.goto("/operations");
  const row = page.getByRole("row").filter({ hasText: `INV-${id}` });
  await row.getByRole("button", { name: `Draft new reminder for Account ${id}` }).click();
  const dialog = page.getByRole("dialog", { name: "Draft a new reminder?" });
  await expect(dialog).toContainText("current figures");
  await dialog.getByRole("button", { name: "Draft new reminder" }).click();
  await expect(row.getByText("Reminder drafted", { exact: true })).toBeVisible();

  await page.goto(`/outbox?tab=waiting&q=INV-${id}`);
  await expect(page.getByRole("navigation", { name: "Waiting list" }).getByRole("link")).toHaveCount(1);
});

test("an outdated reminder says what changed and can be replaced", async ({ page, request }, info) => {
  const id = unique(info);
  await deliver(request, "Invoice.PastDue", invoice(id));
  await deliver(request, "Invoice.PastDue", invoice(id, { days_past_due: 52, balance_due: 300 }));
  await openDraft(page, "waiting", `INV-${id}`);
  const decision = page.getByRole("region", { name: "Your decision" });
  await expect(decision).toContainText("It says 45 days and $420.00; the invoice is now 52 days and $300.00.");
  await expect(decision.getByRole("button", { name: "Draft new reminder" })).toHaveClass(/btn-primary/);
  await expect(decision.getByRole("button", { name: "Approve draft" })).toHaveClass(/btn-secondary/);
  await expect(page.getByRole("navigation", { name: "Waiting list", includeHidden: true })).toContainText("Out of date");

  await decision.getByRole("button", { name: "Draft new reminder" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Draft new reminder" }).click();
  await expect(page.getByRole("link", { name: "See waiting drafts" })).toBeVisible();
  await expect(page.getByRole("status", { name: "Decision" })).toContainText("Closed automatically");
});

test("a failed event shows its field problem and offers no replay", async ({ page, request }, info) => {
  const name = `Broken${unique(info)}`;
  const response = await send(request, "Quote.Requested", trip(name, { pickup_datetime: "2027-03-01" }));
  expect(response.status()).toBe(422);

  await page.goto(`/events?q=${name}`);
  await page.getByRole("link", { name: "Quote requested" }).filter({ visible: true }).first().click();
  const main = page.getByRole("main");
  await expect(main).toContainText("pickup_datetime: Must include a pickup time.");
  await expect(main).toContainText("Correct it in dispatch and send a new event.");
  await expect(main).toContainText(`Mr. ${name}, received`);
  await expect(page.getByRole("button", { name: "Replay event" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Workflow runs" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Back to events" })).toBeVisible();
});

test("an invoice with nothing owed is not overdue", async ({ page, request }, info) => {
  const id = unique(info);
  await deliver(request, "Invoice.PastDue", invoice(id, { balance_due: 0, days_past_due: 950 }));

  await page.goto("/");
  await expect(page.getByRole("region", { name: "Overdue invoices" })).not.toContainText(`Account ${id}`);

  await page.goto("/operations");
  const row = page.getByRole("row").filter({ hasText: `INV-${id}` });
  await expect(row.getByText("Nothing due", { exact: true })).toBeVisible();
  await expect(row.getByRole("button", { name: /reminder/ })).toHaveCount(0);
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

test("on a phone, bookings and invoices fit the screen", async ({ page, request, isMobile }, info) => {
  test.skip(!isMobile, "Wide screens keep the tables.");
  const id = unique(info);
  await deliver(request, "Quote.Requested", trip(`Phone${id}`));
  await deliver(request, "Invoice.PastDue", invoice(id, { days_past_due: 10 }));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/operations");

  for (const name of ["Bookings", "Invoices"]) {
    const region = page.getByRole("region", { name, exact: true });
    expect(await region.evaluate((node) => node.scrollWidth - node.clientWidth), name).toBeLessThanOrEqual(0);
  }
  const button = page.getByRole("button", { name: `Mark invoice INV-${id} as paid` });
  const box = (await button.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(360);

  await page.goto("/events");
  const link = page.getByRole("list", { name: "Events" }).getByRole("link").first();
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

async function approve(page: Page, q: string) {
  await openDraft(page, "waiting", q);
  await page.getByRole("button", { name: "Approve draft" }).click();
  await expect(page.getByRole("status", { name: "Decision" })).toContainText("Approved");
}

test("approved letters overtaken by payments are listed and say not to send", async ({ page, request, isMobile }, info) => {
  const paid = unique(info);
  const part = `${paid}part`;
  for (const id of [paid, part]) {
    await deliver(request, "Invoice.PastDue", invoice(id));
    await approve(page, `INV-${id}`);
  }
  await deliver(request, "Invoice.Paid", { invoice_id: `INV-${paid}` });
  await deliver(request, "Invoice.Paid", { invoice_id: `INV-${part}`, balance_due: 120 });

  await page.goto("/");
  const panel = page.getByRole("region", { name: "Already approved, now out of date" });
  const board = page.getByRole("region", { name: /waiting for you|your decision/ });
  const above = (await panel.boundingBox())!.y < (await board.boundingBox())!.y;
  expect(above, "above the drafts only on a phone").toBe(isMobile);
  await expect(panel.getByRole("listitem").filter({ hasText: `Account ${part}` })).toContainText("Balance changed");
  const line = panel.getByRole("listitem").filter({ has: page.getByText(`Account ${paid}`, { exact: true }) });
  await expect(line).toContainText("Invoice paid");
  await line.getByRole("link", { name: `Open letter for Account ${paid}` }).click();

  const decision = page.getByRole("status", { name: "Decision" });
  await expect(decision).toContainText("This invoice was paid after the letter was approved. Do not send the letter.");
  await expect(decision).not.toContainText("Send it from Gmail");

  await openDraft(page, "approved", `INV-${part}`);
  await expect(decision).toContainText("The balance is now $120.00; this letter says $420.00. Do not send it as it is.");
  await expect(page.getByRole("navigation", { name: "Approved list", includeHidden: true })).toContainText("Balance changed");
});

test("Operations shows only the fare dispatch sent and flags an earlier cancellation", async ({ page, request }, info) => {
  const id = unique(info);
  await deliver(request, "Quote.Requested", trip(`Nofare${id}`, { quoted_fare: "" }));
  await deliver(request, "Reservation.Cancelled", { reservation_id: `early-${id}` });
  await deliver(request, "Reservation.Created", trip(`Early${id}`, { reservation_id: `early-${id}` }));
  await page.goto("/operations");
  await expect(page.getByRole("row").filter({ hasText: `Nofare${id}` })).toContainText("None sent");
  await expect(page.getByRole("row").filter({ hasText: `Early${id}` })).toContainText("Cancelled earlier");
});

test("events that match nothing say so, and matched ones link the letter", async ({ page, request }, info) => {
  const id = unique(info);
  const openEvent = async (label: string, q: string) => {
    await page.goto(`/events?q=${q}`);
    await page.getByRole("link", { name: label }).filter({ visible: true }).first().click();
    await expect(page.getByRole("button", { name: "Replay event" })).toBeVisible();
  };
  await deliver(request, "Reservation.Cancelled", { reservation_id: `ghost-${id}` });
  await openEvent("Booking cancelled", `ghost-${id}`);
  await expect(page.getByRole("main")).toContainText("No booking found");
  await page.getByRole("button", { name: "Replay event" }).click();
  await expect(page.getByRole("dialog")).toContainText("It drafts nothing.");

  await deliver(request, "Reservation.Created", trip(`Match${id}`, { reservation_id: `real-${id}` }));
  await deliver(request, "Reservation.Cancelled", { reservation_id: `real-${id}` });
  await openEvent("Booking cancelled", `real-${id}`);
  await expect(page.getByRole("main")).toContainText(`Booking for Mr. Match${id}.`);
  await page.getByRole("link", { name: "Open letter" }).click();
  await expect(page.getByRole("status", { name: "Decision" })).toContainText("Closed automatically");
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
