import { deliverSample, expect, test } from "./fixtures";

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
