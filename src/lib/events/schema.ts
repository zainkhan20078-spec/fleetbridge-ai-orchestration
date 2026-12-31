import { z } from "zod";
import { hasClockTime, parseDispatchDate } from "@/lib/time";

const isoDateTime = z
  .union([z.string(), z.date()])
  .transform((value) => (value instanceof Date ? value : parseDispatchDate(value)))
  .refine((value) => !Number.isNaN(value.getTime()), {
    message: "Must be a parseable ISO-8601 date-time.",
  });

// A pickup without a clock time would be confirmed to the guest at an invented hour.
const pickupDateTime = z
  .union([z.date(), z.string().refine(hasClockTime, { message: "Must include a pickup time." })])
  .pipe(isoDateTime);

export const locationSchema = z.union([
  z.string(),
  z
    .object({
      line1: z.string().optional(),
      line_1: z.string().optional(),
      address: z.string().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      postal_code: z.string().optional(),
      postalCode: z.string().optional(),
      airport_code: z.string().optional(),
      airportCode: z.string().optional(),
      airport: z.string().optional(),
    })
    .passthrough(),
]);

// Stripping stray characters would read "135-150" as 135 and "$135 (2 hr)" as 1352.
const fareSchema = z
  .union([z.number(), z.string()])
  .transform((value) => {
    if (typeof value === "number") return value;
    const cleaned = value.replace(/usd|[$,\s]/gi, "");
    return /^\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : Number.NaN;
  })
  .refine((value) => Number.isFinite(value) && value >= 0, {
    message: "Must be an amount of zero or more.",
  });

// Commas and angle brackets would add recipients to the drafted message.
const emailSchema = z
  .string()
  .trim()
  .min(3)
  .refine((value) => /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>"]+$/.test(value), {
    message: "Must be a valid email address.",
  });

const quoteFields = {
  passenger_name: z.string().trim().min(2),
  passenger_email: emailSchema.optional(),
  passenger_phone: z.string().trim().optional(),
  pickup_datetime: pickupDateTime,
  pickup_location: locationSchema,
  dropoff_location: locationSchema,
  vehicle_type_requested: z.string().trim().min(2),
  corporate_account_id: z.string().trim().optional(),
  corporate_name: z.string().trim().optional(),
  quoted_fare: fareSchema.optional(),
  passengers: z.coerce.number().int().min(1).max(24).optional(),
  flight_number: z.string().trim().optional(),
  trip_type: z.string().trim().optional(),
  reservation_id: z.string().trim().optional(),
};

export const quoteRequestSchema = z.object(quoteFields);

export const reservationCreatedSchema = z.object(quoteFields);

export const invoicePastDueSchema = z.object({
  billing_contact_email: emailSchema,
  corporate_name: z.string().trim().min(2),
  invoice_number: z.string().trim().min(1),
  balance_due: fareSchema,
  days_past_due: z.coerce.number().int().min(0).max(3650),
  due_date: isoDateTime.optional(),
  account_id: z.string().trim().optional(),
  invoice_id: z.string().trim().optional(),
});

export const shiftCompletedSchema = z.object({
  driver_id: z.string().trim().min(1),
  driver_name: z.string().trim().optional(),
  trips_completed: z.coerce.number().int().min(0).max(100),
  total_revenue: fareSchema,
  incident_flags: z.union([z.array(z.string()), z.string()]).optional(),
  completed_at: isoDateTime.optional(),
  shift_id: z.string().trim().optional(),
});

export const reservationCancelledSchema = z.object({
  reservation_id: z.string().trim().min(1),
});

export const invoicePaidSchema = z
  .object({
    invoice_id: z.string().trim().optional(),
    invoice_number: z.string().trim().optional(),
    // Above zero it is a part payment.
    balance_due: fareSchema.optional(),
  })
  .refine((value) => value.invoice_id || value.invoice_number, {
    path: ["invoice_id"],
    message: "An invoice_id or invoice_number is required.",
  });
