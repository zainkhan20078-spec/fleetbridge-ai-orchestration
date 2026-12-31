/** Sample deliveries for the console simulator, shaped as Limo Anywhere and Zapier send them. */

import { WORKFLOW_CONFIG } from "@/lib/config";
import { WORKFLOW } from "@/lib/workflows/names";

type DemoScenarioKey =
  | "quote-sedan"
  | "quote-sprinter"
  | "invoice-escalation"
  | "invoice-monitor"
  | "shift-completed"
  | "zapier-quote";

type DemoScenario = {
  key: DemoScenarioKey;
  label: string;
  description: string;
  eventType: string;
  module: typeof WORKFLOW.bookingLetter | typeof WORKFLOW.invoiceReminder | "ingest";
  build: () => Record<string, unknown>;
};

const uid = (): string =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const QUARTER_HOUR = 15 * 60 * 1000;

const isoOffset = (hoursFromNow: number): string =>
  new Date(Math.round((Date.now() + hoursFromNow * 60 * 60 * 1000) / QUARTER_HOUR) * QUARTER_HOUR).toISOString();

// Each scenario has its own range so that two demo invoices never share a number.
const invoiceNumber = (range: number): string => `PSS-2026-${range + Math.floor(Math.random() * 1000)}`;

export const DEMO_SCENARIOS: DemoScenario[] = [
  {
    key: "quote-sedan",
    label: "Quote: Executive Sedan, LAS arrival",
    description:
      "Quote.Requested from Terminal 1 to the Wynn. The calculated fare matches the dispatch fare, so Booking letters drafts a clean quote.",
    eventType: "Quote.Requested",
    module: WORKFLOW.bookingLetter,
    build: () => ({
      event_type: "Quote.Requested",
      event_id: `evt_quote_${uid()}`,
      payload: {
        passenger_name: "Mr. Marcus Whitcombe",
        passenger_email: "m.whitcombe@meridiancapital.example",
        passenger_phone: "+1 702 555 0188",
        pickup_datetime: isoOffset(30),
        pickup_location: {
          line1: "Harry Reid International Airport, Terminal 1",
          city: "Las Vegas",
          state: "NV",
          postal_code: "89119",
          airport_code: "LAS",
        },
        dropoff_location: {
          line1: "Wynn Las Vegas, 3131 S Las Vegas Blvd",
          city: "Las Vegas",
          state: "NV",
        },
        vehicle_type_requested: "Sedan",
        corporate_account_id: "CORP-1041",
        corporate_name: "Meridian Capital Partners",
        quoted_fare: 135.6,
        passengers: 2,
        flight_number: "DL1042",
        trip_type: "transfer",
      },
    }),
  },
  {
    key: "quote-sprinter",
    label: "Reservation: Executive Sprinter, convention",
    description:
      "Reservation.Created for a board delegation at the Convention Center. Pricing applies the published convention flat rate.",
    eventType: "Reservation.Created",
    module: WORKFLOW.bookingLetter,
    build: () => ({
      event_type: "Reservation.Created",
      event_id: `evt_res_${uid()}`,
      payload: {
        PassengerName: "Ms. Elena Vasquez",
        PassengerEmail: "e.vasquez@atlasindustrial.example",
        PickupDateTime: isoOffset(68),
        PickupAddress: "The Palazzo Tower, 3325 S Las Vegas Blvd, Las Vegas, NV",
        DropoffAddress: "Las Vegas Convention Center, West Hall",
        VehicleType: "Executive Sprinter",
        CorporateAccountID: "CORP-2088",
        CorporateName: "Atlas Industrial Holdings",
        QuotedFare: "334.50",
        PassengerCount: 9,
        TripType: "transfer",
        ReservationID: `RES-${uid().slice(0, 6).toUpperCase()}`,
      },
    }),
  },
  {
    key: "invoice-escalation",
    label: "Invoice: 52 days past due, escalate",
    description:
      `Invoice.PastDue beyond the ${WORKFLOW_CONFIG.reminderAfterDays}-day threshold. Invoice reminders drafts the letter and posts the priority card to #ar-alerts.`,
    eventType: "Invoice.PastDue",
    module: WORKFLOW.invoiceReminder,
    build: () => ({
      event_type: "Invoice.PastDue",
      event_id: `evt_inv_${uid()}`,
      payload: {
        billing_contact_email: "accounts.payable@mesaverde.example",
        corporate_name: "Mesa Verde Development Group",
        invoice_number: invoiceNumber(5000),
        balance_due: 6215.25,
        days_past_due: 52,
        due_date: isoOffset(-52 * 24),
        account_id: "CORP-3311",
        invoice_id: `INV-${uid()}`,
      },
    }),
  },
  {
    key: "invoice-monitor",
    label: "Invoice: 18 days past due, monitor",
    description:
      "Invoice.PastDue inside the grace window. The policy gate records the receivable and suppresses escalation.",
    eventType: "Invoice.PastDue",
    module: "ingest",
    build: () => ({
      event_type: "Invoice.PastDue",
      event_id: `evt_inv_${uid()}`,
      payload: {
        BillingContactEmail: "ap@silveradoevents.example",
        CorporateName: "Silverado Event Partners",
        InvoiceNumber: invoiceNumber(7000),
        BalanceDue: "940.00",
        DaysPastDue: 18,
        AccountID: "CORP-4402",
        InvoiceID: `INV-${uid()}`,
      },
    }),
  },
  {
    key: "shift-completed",
    label: "Shift: completed with incident flags",
    description:
      "Shift.Completed for the overnight rotation. Ingested immediately and rolled into the next Daily audit.",
    eventType: "Shift.Completed",
    module: "ingest",
    build: () => ({
      event_type: "Shift.Completed",
      event_id: `evt_shift_${uid()}`,
      payload: {
        driver_id: "DRV-204",
        driver_name: "A. Delgado",
        trips_completed: 9,
        total_revenue: 1875.5,
        incident_flags: ["Late arrival: I-15 closure", "Guest left folio in vehicle"],
        completed_at: isoOffset(-3),
        shift_id: `SHIFT-${uid()}`,
      },
    }),
  },
  {
    key: "zapier-quote",
    label: "Quote: Zapier envelope, variance review",
    description:
      "Zapier-style `{ event, data, zap_meta }` wrapper. The dispatch fare deviates more than 5% so the draft is flagged for review.",
    eventType: "Quote.Requested",
    module: WORKFLOW.bookingLetter,
    build: () => ({
      event: "quote_requested",
      id: `zap_${uid()}`,
      zap_meta: { id: "zap-88213", attempt: 1, hook_id: "hook_ar_01" },
      data: {
        passenger_name: "Dr. Priya Raghavan",
        passenger_email: "p.raghavan@northstarhealth.example",
        pickup_datetime: isoOffset(52),
        pickup_location: "Bellagio Hotel & Casino, Las Vegas, NV",
        dropoff_location: "Harry Reid International Airport, Terminal 1",
        vehicle_type_requested: "VIP SUV",
        corporate_account_id: "CORP-5520",
        corporate_name: "Northstar Health Systems",
        quoted_fare: 165.0,
        passengers: 4,
        flight_number: "WN2214",
        trip_type: "transfer",
      },
    }),
  },
];

export const getScenario = (key: string): DemoScenario | undefined =>
  DEMO_SCENARIOS.find((scenario) => scenario.key === key);
