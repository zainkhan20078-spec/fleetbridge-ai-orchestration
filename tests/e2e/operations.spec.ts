import { deliver, expect, invoice, test, trip, unique } from "./fixtures";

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

test("Operations shows only the fare dispatch sent and flags an earlier cancellation", async ({ page, request }, info) => {
  const id = unique(info);
  await deliver(request, "Quote.Requested", trip(`Nofare${id}`, { quoted_fare: "" }));
  await deliver(request, "Reservation.Cancelled", { reservation_id: `early-${id}` });
  await deliver(request, "Reservation.Created", trip(`Early${id}`, { reservation_id: `early-${id}` }));
  await page.goto("/operations");
  await expect(page.getByRole("row").filter({ hasText: `Nofare${id}` })).toContainText("None sent");
  await expect(page.getByRole("row").filter({ hasText: `Early${id}` })).toContainText("Cancelled earlier");
});
