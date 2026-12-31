import { deliver, expect, openDraft, test, trip, unique } from "./fixtures";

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
