import { expect, test } from "./fixtures";

test("marking an invoice paid asks first and takes it off the overdue list", async ({ page, request }, info) => {
  const id = `${info.project.name}-${Date.now()}`;
  const account = `Paid Test ${id}`;
  const invoice = `INV-${id}`;
  const delivered = await request.post("/api/webhooks/limo-anywhere", {
    data: {
      event_type: "Invoice.PastDue",
      event_id: `evt_${id}`,
      payload: {
        billing_contact_email: "accounts@paid-test.example",
        corporate_name: account,
        invoice_number: invoice,
        balance_due: 100,
        // Older than the sample invoices, so it is among the five on the Overview.
        days_past_due: 900,
        invoice_id: invoice,
      },
    },
  });
  expect(delivered.ok()).toBe(true);

  await page.goto("/");
  await expect(page.getByRole("region", { name: "Overdue invoices" })).toContainText(account);

  await page.goto("/operations");
  const row = page.getByRole("row").filter({ hasText: invoice });
  await row.getByRole("button", { name: `Mark invoice ${invoice} as paid` }).click();
  const dialog = page.getByRole("dialog", { name: `Mark invoice ${invoice} as paid?` });
  await expect(dialog).toContainText("gets no more reminders");
  await dialog.getByRole("button", { name: "Mark as paid" }).click();

  await expect(row.getByRole("cell", { name: "Paid", exact: true })).toBeVisible();
  await expect(row.getByRole("button")).toHaveCount(0);

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Overdue invoices" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Overdue invoices" })).not.toContainText(account);
});
