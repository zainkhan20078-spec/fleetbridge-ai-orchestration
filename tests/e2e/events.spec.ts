import { deliver, expect, send, test, trip, unique } from "./fixtures";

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
