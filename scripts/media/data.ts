/** The sample records the pictures are taken of. All of it is invented. */
import type { Page } from "@playwright/test";

export type Seed = { priya: string; invoice: string; failedEvent: string };

const post = async (page: Page, url: string, data: unknown = {}) => {
  const response = await page.request.post(url, { data });
  if (!response.ok() && response.status() !== 422) throw new Error(`${url}: ${response.status()}`);
  return (await response.json()) as Record<string, unknown>;
};

const inHours = (hours: number): string =>
  new Date(Math.ceil((Date.now() + hours * 3600_000) / 3600_000) * 3600_000).toISOString();

const send = (page: Page, base: string, event_type: string, payload: Record<string, unknown>) =>
  post(page, `${base}/api/webhooks/limo-anywhere`, {
    event_type,
    event_id: `evt-media-${Math.random().toString(36).slice(2)}`,
    payload,
  });

/** The newest letter that mentions `q`. */
export async function letter(page: Page, base: string, q: string): Promise<string> {
  const response = await page.request.get(`${base}/api/artifacts?kind=gmail_draft&q=${encodeURIComponent(q)}`);
  return ((await response.json()) as { artifacts: Array<{ id: string }> }).artifacts[0].id;
}

/** Gives every page something to show. */
export async function seed(page: Page, base: string): Promise<Seed> {
  // First, so that it is the oldest waiting draft. A private client, so there are no account terms.
  await send(page, base, "Quote.Requested", {
    passenger_name: "Dr. Priya Raghavan",
    passenger_email: "p.raghavan@northstarhealth.example",
    pickup_datetime: inHours(52),
    pickup_location: "Bellagio Hotel & Casino, Las Vegas, NV",
    dropoff_location: "Harry Reid International Airport, Terminal 1",
    vehicle_type_requested: "VIP SUV",
    quoted_fare: 165,
    passengers: 4,
    flight_number: "WN2214",
  });
  for (const scenario of ["quote-sprinter", "shift-completed", "invoice-monitor"]) {
    await post(page, `${base}/api/simulate`, { scenario });
  }
  // No pickup time, so that the events list has a failure to show.
  const failed = await send(page, base, "Quote.Requested", {
    passenger_name: "Mr. Daniel Osei",
    pickup_datetime: "2027-01-12",
    pickup_location: "LAS Terminal 1",
    dropoff_location: "Bellagio",
    vehicle_type_requested: "Sedan",
  });
  await post(page, `${base}/api/actions/ar-sweep`);
  await post(page, `${base}/api/actions/daily-audit`);

  return {
    priya: await letter(page, base, "Raghavan"),
    invoice: await letter(page, base, "Canyon Ridge"),
    failedEvent: String(failed.eventRowId),
  };
}

export type Situations = { cancelled: string; withheld: string; outOfDate: string };

/**
 * Letters that later events have overtaken. They add their own records, so they are made
 * after everything that counts what is on the screen.
 */
export async function situations(page: Page, base: string): Promise<Situations> {
  const approve = (id: string) => post(page, `${base}/api/artifacts/${id}/review`, { decision: "approved" });
  const trip = (passenger_name: string, extra: Record<string, unknown>) => ({
    passenger_name,
    passenger_email: "guest@example.com",
    pickup_datetime: inHours(72),
    pickup_location: "Harry Reid International Airport, Terminal 3",
    dropoff_location: "Wynn Las Vegas",
    vehicle_type_requested: "Sedan",
    quoted_fare: 135.6,
    flight_number: "DL1042",
    ...extra,
  });
  const invoice = (corporate_name: string, number: string) => ({
    billing_contact_email: "accounts@example.com",
    corporate_name,
    invoice_number: number,
    invoice_id: number,
  });

  await send(page, base, "Reservation.Created", trip("Ms. Grace Lindqvist", { reservation_id: "RES-MEDIA-1" }));
  const cancelled = await letter(page, base, "Lindqvist");
  await approve(cancelled);
  await send(page, base, "Reservation.Cancelled", { reservation_id: "RES-MEDIA-1" });

  await send(page, base, "Quote.Requested", trip("Mr. Tomas Rivera", { dropoff_location: "12 Mesa Road, Pahrump, NV" }));

  const paid = invoice("Silver State Conventions", "PSS-2026-0548");
  await send(page, base, "Invoice.PastDue", { ...paid, balance_due: 2150, days_past_due: 38 });
  await approve(await letter(page, base, "PSS-2026-0548"));
  await send(page, base, "Invoice.Paid", paid);

  const partly = invoice("Desert Bloom Events", "PSS-2026-0555");
  await send(page, base, "Invoice.PastDue", { ...partly, balance_due: 4200, days_past_due: 45 });
  await send(page, base, "Invoice.PastDue", { ...partly, balance_due: 3000, days_past_due: 52 });

  return {
    cancelled,
    withheld: await letter(page, base, "Rivera"),
    outOfDate: await letter(page, base, "PSS-2026-0555"),
  };
}
