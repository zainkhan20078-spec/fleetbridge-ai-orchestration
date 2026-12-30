import { WORKFLOW } from "@/lib/workflows/names";

export const CANONICAL_EVENT_TYPES = [
  "Reservation.Created",
  "Quote.Requested",
  "Invoice.PastDue",
  "Shift.Completed",
  "Reservation.Cancelled",
  "Invoice.Paid",
] as const;

export type CanonicalEventType = (typeof CANONICAL_EVENT_TYPES)[number];

export type WebhookTransport = "native" | "zapier";

export class UnsupportedEventError extends Error {
  constructor(public readonly received: string) {
    super(
      `Unsupported event type "${received}". Supported: ${CANONICAL_EVENT_TYPES.join(", ")}.`,
    );
    this.name = "UnsupportedEventError";
  }
}

export class EventValidationError extends Error {
  constructor(
    message: string,
    public readonly issues: Array<{ path: string; message: string }>,
  ) {
    super(message);
    this.name = "EventValidationError";
  }
}

export type NormalizedLocation = {
  raw: string;
  line1: string;
  city: string;
  state: string;
  postalCode: string | null;
  airportCode: string | null;
};

export type NormalizedQuoteEvent = {
  kind: "quote";
  eventType: "Quote.Requested" | "Reservation.Created";
  passengerName: string;
  passengerEmail: string | null;
  passengerPhone: string | null;
  pickupDatetime: string;
  pickupLocation: NormalizedLocation;
  dropoffLocation: NormalizedLocation;
  vehicleTypeRequested: string;
  corporateAccountId: string | null;
  corporateName: string | null;
  quotedFare: number | null;
  passengers: number;
  flightNumber: string | null;
  tripType: string;
  externalId: string | null;
};

export type NormalizedInvoiceEvent = {
  kind: "invoice";
  eventType: "Invoice.PastDue";
  billingContactEmail: string;
  corporateName: string;
  invoiceNumber: string;
  balanceDue: number;
  daysPastDue: number;
  dueDate: string | null;
  accountId: string | null;
  externalId: string;
};

type NormalizedShiftEvent = {
  kind: "shift";
  eventType: "Shift.Completed";
  driverId: string;
  driverName: string | null;
  tripsCompleted: number;
  totalRevenue: number;
  incidentFlags: string[];
  completedAt: string;
  externalId: string;
};

type NormalizedCancellationEvent = {
  kind: "cancellation";
  eventType: "Reservation.Cancelled";
  externalId: string;
  /** For the console's event list; replaced by the matched booking's name. */
  passengerName: string | null;
};

export type NormalizedPaymentEvent = {
  kind: "payment";
  eventType: "Invoice.Paid";
  invoiceId: string | null;
  invoiceNumber: string | null;
  /** What is still owed; above zero means a part payment. */
  balanceDue: number | null;
  corporateName: string | null;
};

export type NormalizedEvent =
  | NormalizedQuoteEvent
  | NormalizedInvoiceEvent
  | NormalizedShiftEvent
  | NormalizedCancellationEvent
  | NormalizedPaymentEvent;

/** webhook_events.routing: what became of an event. */
export const ROUTING = {
  bookingLetter: WORKFLOW.bookingLetter,
  invoiceReminder: WORKFLOW.invoiceReminder,
  reminderNotDue: "ar-monitor",
  shiftSaved: "shift-ingest",
  bookingCancelled: "booking-cancelled",
  invoicePaid: "invoice-paid",
  partPayment: "invoice-part-paid",
  superseded: "superseded",
  noMatch: "no-match",
  /** The payload failed validation and would fail the same way again. */
  invalid: "invalid",
  pending: "pending",
  none: "none",
} as const;
