import { approve, deliver, expect, invoice, openDraft, test, unique } from "./fixtures";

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
