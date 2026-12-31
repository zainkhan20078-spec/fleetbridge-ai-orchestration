import { type APIRequestContext, expect, type Page, test as base, type TestInfo } from "@playwright/test";

type Fixtures = { consoleErrors: string[] };

export const test = base.extend<Fixtures>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("pageerror", (error) => errors.push(error.message));
      await use(errors);
      expect(errors, "browser console errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export async function deliverSample(request: APIRequestContext, scenario = "quote-sedan"): Promise<void> {
  const response = await request.post("/api/simulate", { data: { scenario } });
  expect(response.ok()).toBe(true);
}

export const menuButton = (page: Page) => page.getByRole("button", { name: "Menu", exact: true });

/** Both projects share one server, so every record needs its own name. */
export const unique = (info: TestInfo) => `${info.project.name}${Date.now()}`;

export const send = (request: APIRequestContext, event_type: string, payload: Record<string, unknown>) =>
  request.post("/api/webhooks/limo-anywhere", {
    data: { event_type, event_id: `evt_${event_type}_${Date.now()}_${Math.random()}`, payload },
  });

export async function deliver(request: APIRequestContext, type: string, payload: Record<string, unknown>) {
  expect((await send(request, type, payload)).ok()).toBe(true);
}

export const trip = (passenger: string, extra: Record<string, unknown> = {}) => ({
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

export const invoice = (id: string, extra: Record<string, unknown> = {}) => ({
  billing_contact_email: "accounts@reminders.example",
  corporate_name: `Account ${id}`,
  invoice_number: `INV-${id}`,
  invoice_id: `INV-${id}`,
  balance_due: 420,
  days_past_due: 45,
  ...extra,
});

export async function openDraft(page: Page, tab: string, q: string) {
  await page.goto(`/outbox?tab=${tab}&q=${q}`);
  await page.getByRole("navigation", { name: / list$/ }).getByRole("link").first().click();
  await expect(page).toHaveURL(/artifact=/);
}

export async function approve(page: Page, q: string) {
  await openDraft(page, "waiting", q);
  await page.getByRole("button", { name: "Approve draft" }).click();
  await expect(page.getByRole("status", { name: "Decision" })).toContainText("Approved");
}
