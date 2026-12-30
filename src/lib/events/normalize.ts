import { z } from "zod";
import { normalizeLocation } from "@/lib/events/location";
import { pickString, pickValue } from "@/lib/events/payload";
import {
  invoicePaidSchema,
  invoicePastDueSchema,
  quoteRequestSchema,
  reservationCancelledSchema,
  reservationCreatedSchema,
  shiftCompletedSchema,
} from "@/lib/events/schema";
import { type CanonicalEventType, EventValidationError, type NormalizedEvent } from "@/lib/events/types";

// Shared, so that both events about one record read its reference the same way.
const RESERVATION_ID_KEYS = ["reservation_id", "ReservationID", "ReservationId", "ConfirmationNumber"];

const INVOICE_NUMBER_KEYS = ["invoice_number", "InvoiceNumber", "InvoiceNo", "InvoiceID"];

const INVOICE_ID_KEYS = ["invoice_id", "InvoiceID", "id"];

const BALANCE_KEYS = ["balance_due", "BalanceDue", "AmountDue", "Balance"];

const PASSENGER_KEYS = ["passenger_name", "PassengerName", "CustomerName", "passenger"];

const CORPORATE_KEYS = ["corporate_name", "CorporateName", "CompanyName", "AccountName"];

type Payload = Record<string, unknown>;

const parseIso = (value: Date): string => value.toISOString();

const raise = (error: z.ZodError): never => {
  throw new EventValidationError(
    "Event payload failed validation.",
    error.issues.map((issue) => ({
      path: issue.path.join(".") || "payload",
      message: issue.message,
    })),
  );
};

const parseOrThrow = <T>(schema: z.ZodType<T>, value: unknown): T => {
  try {
    return schema.parse(value);
  } catch (error) {
    if (error instanceof z.ZodError) raise(error);
    throw error;
  }
};

const quoteCandidate = (payload: Payload) => ({
  passenger_name: pickString(payload, PASSENGER_KEYS),
  passenger_email: pickString(payload, ["passenger_email", "PassengerEmail", "CustomerEmail", "email"]),
  passenger_phone: pickString(payload, ["passenger_phone", "PassengerPhone", "CustomerPhone", "phone"]),
  pickup_datetime: pickValue(payload, ["pickup_datetime", "PickupDateTime", "PickupDate", "pickup_time"]),
  pickup_location:
    pickValue(payload, ["pickup_location", "PickupLocation", "PickupAddress", "Origin"]) ??
    pickValue(payload, ["PickupAddressLine1"]),
  dropoff_location:
    pickValue(payload, ["dropoff_location", "DropoffLocation", "DropoffAddress", "Destination"]) ??
    pickValue(payload, ["DropoffAddressLine1"]),
  vehicle_type_requested: pickString(payload, [
    "vehicle_type_requested",
    "VehicleTypeRequested",
    "VehicleType",
    "vehicle_class",
  ]),
  corporate_account_id: pickString(payload, [
    "corporate_account_id",
    "CorporateAccountID",
    "CorporateAccountId",
    "AccountID",
  ]),
  corporate_name: pickString(payload, ["corporate_name", "CorporateName", "CompanyName", "AccountName"]),
  quoted_fare: pickValue(payload, ["quoted_fare", "QuotedFare", "QuoteAmount", "EstimatedFare", "fare"]),
  passengers: pickValue(payload, ["passengers", "PassengerCount", "Pax"]),
  flight_number: pickString(payload, ["flight_number", "FlightNumber", "AirlineFlightNumber"]),
  trip_type: pickString(payload, ["trip_type", "TripType", "ServiceType"]),
  reservation_id: pickString(payload, RESERVATION_ID_KEYS),
});

const quoteEvent = (eventType: "Quote.Requested" | "Reservation.Created", payload: Payload): NormalizedEvent => {
  const schema = eventType === "Quote.Requested" ? quoteRequestSchema : reservationCreatedSchema;
  const data = parseOrThrow(schema, quoteCandidate(payload));
  return {
    kind: "quote",
    eventType,
    passengerName: data.passenger_name,
    passengerEmail: data.passenger_email ?? null,
    passengerPhone: data.passenger_phone ?? null,
    pickupDatetime: parseIso(data.pickup_datetime),
    pickupLocation: normalizeLocation(data.pickup_location),
    dropoffLocation: normalizeLocation(data.dropoff_location),
    vehicleTypeRequested: data.vehicle_type_requested,
    corporateAccountId: data.corporate_account_id ?? null,
    corporateName: data.corporate_name ?? null,
    quotedFare: data.quoted_fare ?? null,
    passengers: data.passengers ?? 1,
    flightNumber: data.flight_number ?? null,
    tripType: data.trip_type ?? "transfer",
    externalId: data.reservation_id ?? null,
  };
};

const invoiceEvent = (payload: Payload): NormalizedEvent => {
  const candidate = {
    billing_contact_email: pickString(payload, [
      "billing_contact_email",
      "BillingContactEmail",
      "BillingEmail",
      "ContactEmail",
    ]),
    corporate_name: pickString(payload, ["corporate_name", "CorporateName", "CompanyName", "AccountName"]),
    invoice_number: pickString(payload, INVOICE_NUMBER_KEYS),
    balance_due: pickValue(payload, BALANCE_KEYS),
    days_past_due: pickValue(payload, ["days_past_due", "DaysPastDue", "DaysOverdue"]),
    due_date: pickValue(payload, ["due_date", "DueDate", "InvoiceDueDate"]),
    account_id: pickString(payload, ["account_id", "AccountID", "CorporateAccountID"]),
    invoice_id: pickString(payload, INVOICE_ID_KEYS),
  };
  const data = parseOrThrow(invoicePastDueSchema, candidate);
  return {
    kind: "invoice",
    eventType: "Invoice.PastDue",
    billingContactEmail: data.billing_contact_email,
    corporateName: data.corporate_name,
    invoiceNumber: data.invoice_number,
    balanceDue: Math.round(data.balance_due * 100) / 100,
    daysPastDue: data.days_past_due,
    dueDate: data.due_date ? parseIso(data.due_date) : null,
    accountId: data.account_id ?? null,
    externalId: data.invoice_id ?? `invoice-${data.invoice_number}`,
  };
};

const cancellationEvent = (payload: Payload): NormalizedEvent => {
  const data = parseOrThrow(reservationCancelledSchema, {
    reservation_id: pickString(payload, RESERVATION_ID_KEYS),
  });
  return {
    kind: "cancellation",
    eventType: "Reservation.Cancelled",
    externalId: data.reservation_id,
    passengerName: pickString(payload, PASSENGER_KEYS) ?? null,
  };
};

const paymentEvent = (payload: Payload): NormalizedEvent => {
  const data = parseOrThrow(invoicePaidSchema, {
    invoice_id: pickString(payload, INVOICE_ID_KEYS),
    invoice_number: pickString(payload, INVOICE_NUMBER_KEYS),
    balance_due: pickValue(payload, BALANCE_KEYS),
  });
  return {
    kind: "payment",
    eventType: "Invoice.Paid",
    invoiceId: data.invoice_id ?? null,
    invoiceNumber: data.invoice_number ?? null,
    balanceDue: data.balance_due === undefined ? null : Math.round(data.balance_due * 100) / 100,
    corporateName: pickString(payload, CORPORATE_KEYS) ?? null,
  };
};

const splitFlags = (flags: string): string[] =>
  flags
    .split(/[,;|]/)
    .map((flag) => flag.trim())
    .filter(Boolean);

const shiftEvent = (payload: Payload): NormalizedEvent => {
  const incidents = pickValue(payload, ["incident_flags", "IncidentFlags", "incidents", "flags"]);
  const candidate = {
    driver_id: pickString(payload, ["driver_id", "DriverID", "DriverId"]),
    driver_name: pickString(payload, ["driver_name", "DriverName"]),
    trips_completed: pickValue(payload, ["trips_completed", "TripsCompleted", "Trips"]),
    total_revenue: pickValue(payload, ["total_revenue", "TotalRevenue", "Revenue"]),
    incident_flags:
      typeof incidents === "string" ? splitFlags(incidents) : incidents,
    completed_at: pickValue(payload, ["completed_at", "CompletedAt", "ShiftDate", "date"]),
    shift_id: pickString(payload, ["shift_id", "ShiftID", "id"]),
  };
  const data = parseOrThrow(shiftCompletedSchema, candidate);
  const incidentFlags = Array.isArray(data.incident_flags)
    ? data.incident_flags
    : splitFlags(data.incident_flags ?? "");
  return {
    kind: "shift",
    eventType: "Shift.Completed",
    driverId: data.driver_id,
    driverName: data.driver_name ?? null,
    tripsCompleted: data.trips_completed,
    totalRevenue: Math.round(data.total_revenue * 100) / 100,
    incidentFlags,
    completedAt: data.completed_at ? parseIso(data.completed_at) : new Date().toISOString(),
    externalId: data.shift_id ?? `shift-${data.driver_id}-${parseIso(data.completed_at ?? new Date())}`,
  };
};

const NORMALIZERS: Record<CanonicalEventType, (payload: Payload) => NormalizedEvent> = {
  "Quote.Requested": (payload) => quoteEvent("Quote.Requested", payload),
  "Reservation.Created": (payload) => quoteEvent("Reservation.Created", payload),
  "Invoice.PastDue": invoiceEvent,
  "Reservation.Cancelled": cancellationEvent,
  "Invoice.Paid": paymentEvent,
  "Shift.Completed": shiftEvent,
};

/** Accepts both snake_case and Limo Anywhere's native PascalCase keys. */
export const normalizeEvent = (eventType: CanonicalEventType, payload: Payload): NormalizedEvent =>
  NORMALIZERS[eventType](payload);
