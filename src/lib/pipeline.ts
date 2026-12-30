/**
 * Limo Anywhere webhook ingestion pipeline.
 *
 *   1. HMAC-SHA256 signature verification of every HTTP delivery, Zapier included
 *   2. Idempotent persistence keyed on (source, event_id)
 *   3. Strict canonical validation
 *   4. Deterministic pricing guardrail
 *   5. Module routing (A / B / shift ingestion)
 *
 * A redelivery of a processed event returns HTTP 200 so the provider stops
 * retrying. A redelivery of a failed or abandoned event is processed again.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { artifacts, invoices, reservations, shifts, webhookEvents } from "@/db/schema";
import { LA_CONFIG, WORKFLOW_CONFIG } from "@/lib/config";
import {
  EventValidationError,
  UnsupportedEventError,
  normalizeEvent,
  unwrapEnvelope,
  type NormalizedEvent,
  type NormalizedQuoteEvent,
  type WebhookEnvelope,
} from "@/lib/events";
import { calculateQuote, getPricingRules } from "@/lib/pricing";
import { applyPayment, isSuperseded, supersededSummary } from "@/lib/invoices";
import { EARLIER_CANCELLATION, cancelTrip, cancelledBefore, settleTrip } from "@/lib/trips";
import { runModuleA } from "@/lib/workflows/module-a";
import { runModuleB, upsertInvoice } from "@/lib/workflows/module-b";

export type SignatureStatus = "verified" | "invalid" | "unverified" | "simulated";

export type IngestResult = {
  httpStatus: number;
  body: Record<string, unknown>;
};

export const SIGNATURE_HEADERS = [
  "x-limo-anywhere-signature",
  "x-webhook-signature",
  "x-signature",
  "x-hub-signature-256",
];

/** Constant-time HMAC verification of the raw request body. */
export function verifySignature(rawBody: string, headers: Headers): SignatureStatus {
  const secret = LA_CONFIG.webhookSecret;
  if (!secret) return "unverified";

  const provided = SIGNATURE_HEADERS.map((header) => headers.get(header)).find(Boolean);
  if (!provided) return "invalid";

  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const candidate = provided.replace(/^sha256=/i, "").trim().toLowerCase();
  const expectedBuffer = Buffer.from(expected, "utf8");
  const candidateBuffer = Buffer.from(candidate, "utf8");
  if (expectedBuffer.length !== candidateBuffer.length) return "invalid";
  return timingSafeEqual(expectedBuffer, candidateBuffer) ? "verified" : "invalid";
}

/** Canonical, JSON-safe snapshot persisted alongside the raw payload. */
const toJsonRecord = (value: unknown): Record<string, unknown> =>
  JSON.parse(JSON.stringify(value)) as Record<string, unknown>;

/** What the console shows for a rejected event: each field and what is wrong with it. */
const fieldProblems = (error: EventValidationError): string =>
  error.issues
    .map(({ path, message }) => `${path}: ${/received undefined/.test(message) ? "Is missing." : message}`)
    .join("; ");

const SOURCE = "limo-anywhere";

/** How long a `received` event is assumed to still have a worker on it. */
const STALE_AFTER_MS = 5 * 60 * 1000;

const persistQuote = async (
  normalized: NormalizedQuoteEvent,
  providerEventId: string,
): Promise<string> => {
  // A retry must not repeat whatever the failed attempt already completed.
  const [draft] = await db
    .select({ id: artifacts.id, metadata: artifacts.metadata })
    .from(artifacts)
    .where(and(eq(artifacts.kind, "gmail_draft"), sql`${artifacts.metadata}->>'providerEventId' = ${providerEventId}`))
    .limit(1);
  if (draft) {
    const rowId = draft.metadata?.reservationRowId;
    if (typeof rowId === "string") await settleTrip(rowId, providerEventId);
    return `A letter for ${normalized.passengerName} already exists.`;
  }

  const rebooked = normalized.externalId ? await cancelledBefore(normalized.externalId, providerEventId) : false;

  const rules = await getPricingRules();
  const breakdown = calculateQuote(
    {
      pickupLocation: normalized.pickupLocation.raw,
      dropoffLocation: normalized.dropoffLocation.raw,
      vehicleTypeRequested: normalized.vehicleTypeRequested,
      tripType: normalized.tripType,
      quotedFare: normalized.quotedFare,
      passengers: normalized.passengers,
      extraReasons: rebooked ? [EARLIER_CANCELLATION] : [],
    },
    rules,
  );

  const [existing] = await db
    .select({ id: reservations.id })
    .from(reservations)
    .where(eq(reservations.eventId, providerEventId))
    .limit(1);
  const [row] = existing
    ? [existing]
    : await db
        .insert(reservations)
        .values({
          externalId: normalized.externalId,
          eventId: providerEventId,
          passengerName: normalized.passengerName,
          passengerEmail: normalized.passengerEmail,
          passengerPhone: normalized.passengerPhone,
          pickupDatetime: new Date(normalized.pickupDatetime),
          pickupLocation: normalized.pickupLocation.raw,
          dropoffLocation: normalized.dropoffLocation.raw,
          vehicleTypeRequested: normalized.vehicleTypeRequested,
          corporateAccountId: normalized.corporateAccountId,
          corporateName: normalized.corporateName,
          quotedFare: (normalized.quotedFare ?? breakdown.total).toFixed(2),
          calculatedFare: breakdown.total.toFixed(2),
          quoteBreakdown: toJsonRecord(breakdown),
          passengers: normalized.passengers,
          flightNumber: normalized.flightNumber,
          tripType: normalized.tripType,
          status: "quoted",
        })
        .returning();

  const moduleA = await runModuleA({
    providerEventId,
    reservation: normalized,
    reservationRowId: row.id,
    breakdown,
  });

  return moduleA.summary;
};

/** Runs the workflow for a validated event and reports where it went. */
const route = async (
  normalized: NormalizedEvent,
  providerEventId: string,
): Promise<{ routed: string; summary: string; matched?: Record<string, string> }> => {
  if (normalized.kind === "quote") {
    return { routed: "module-a", summary: await persistQuote(normalized, providerEventId) };
  }

  if (normalized.kind === "invoice") {
    const [known] = await db.select().from(invoices).where(eq(invoices.externalId, normalized.externalId));
    if (known && (await isSuperseded(known, providerEventId))) {
      return { routed: "superseded", summary: supersededSummary(known.invoiceNumber), matched: { invoiceRowId: known.id } };
    }
    const invoice = await upsertInvoice(normalized);
    const matched = { invoiceRowId: invoice.id };
    // A paid invoice also goes to Module B, so that a skipped run records why nothing was drafted.
    if (invoice.status === "resolved" || invoice.daysPastDue > WORKFLOW_CONFIG.arEscalationDays) {
      const result = await runModuleB({ providerEventId, invoice, trigger: "webhook" });
      return { routed: result.status === "skipped" ? "ar-monitor" : "module-b", summary: result.summary, matched };
    }
    return {
      routed: "ar-monitor",
      matched,
      summary: `${invoice.corporateName}: invoice ${invoice.invoiceNumber} tracked at ${invoice.daysPastDue} days past due.`,
    };
  }

  if (normalized.kind === "cancellation") {
    const { summary, passengerName } = await cancelTrip(normalized.externalId, providerEventId);
    return passengerName
      ? { routed: "booking-cancelled", summary, matched: { passengerName } }
      : { routed: "no-match", summary };
  }

  if (normalized.kind === "payment") {
    const { routed, summary, invoice } = await applyPayment(normalized, providerEventId);
    return {
      routed,
      summary,
      matched: invoice && { invoiceRowId: invoice.id, corporateName: invoice.corporateName },
    };
  }

  // Shift.Completed is only stored here; Module C reads it in its daily batch.
  const saved = await db
    .insert(shifts)
    .values({
      externalId: normalized.externalId,
      driverId: normalized.driverId,
      driverName: normalized.driverName,
      tripsCompleted: normalized.tripsCompleted,
      totalRevenue: normalized.totalRevenue.toFixed(2),
      incidentFlags: normalized.incidentFlags,
      completedAt: new Date(normalized.completedAt),
    })
    .onConflictDoNothing({ target: shifts.externalId })
    .returning({ id: shifts.id });
  return {
    routed: "shift-ingest",
    summary:
      saved.length > 0
        ? `Shift for driver ${normalized.driverId} ingested (${normalized.tripsCompleted} trips). It will feed the next daily audit.`
        : `Shift for driver ${normalized.driverId} is already saved; it is not counted twice.`,
  };
};

/**
 * Inserts the event, or takes over an earlier delivery that did not finish.
 * Each branch is a single statement, so concurrent redeliveries have one winner.
 * While a row is `received`, `processedAt` holds the time it was last claimed.
 */
const claimEvent = async (
  envelope: WebhookEnvelope,
  signatureStatus: SignatureStatus,
  body: Record<string, unknown>,
): Promise<string | null> => {
  const values = {
    eventType: envelope.eventType,
    transport: envelope.transport,
    signatureStatus,
    status: "received",
    routing: "pending",
    payload: body,
  };

  const [inserted] = await db
    .insert(webhookEvents)
    .values({ ...values, eventId: envelope.eventId, source: SOURCE, attempts: 1 })
    .onConflictDoNothing({ target: [webhookEvents.source, webhookEvents.eventId] })
    .returning({ id: webhookEvents.id });
  if (inserted) return inserted.id;

  const staleBefore = new Date(Date.now() - STALE_AFTER_MS);
  const [reclaimed] = await db
    .update(webhookEvents)
    .set({ ...values, error: null, processedAt: new Date(), attempts: sql`${webhookEvents.attempts} + 1` })
    .where(
      and(
        eq(webhookEvents.source, SOURCE),
        eq(webhookEvents.eventId, envelope.eventId),
        or(
          // "invalid" marks a payload that would fail the same way every time.
          and(eq(webhookEvents.status, "failed"), ne(webhookEvents.routing, "invalid")),
          and(
            eq(webhookEvents.status, "received"),
            lt(sql`coalesce(${webhookEvents.processedAt}, ${webhookEvents.receivedAt})`, sql`${staleBefore.toISOString()}::timestamptz`),
          ),
        ),
      ),
    )
    .returning({ id: webhookEvents.id });
  return reclaimed?.id ?? null;
};

export async function ingestWebhook(input: {
  rawBody: string;
  headers: Headers;
  transport?: "http" | "simulator";
}): Promise<IngestResult> {
  const signatureStatus: SignatureStatus =
    input.transport === "simulator" ? "simulated" : verifySignature(input.rawBody, input.headers);

  if (signatureStatus === "invalid") {
    return {
      httpStatus: 401,
      body: {
        ok: false,
        error: "invalid_signature",
        message: "HMAC signature verification failed. Confirm LIMO_ANYWHERE_WEBHOOK_SECRET.",
      },
    };
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(input.rawBody);
  } catch {
    return {
      httpStatus: 400,
      body: { ok: false, error: "invalid_json", message: "Request body must be valid JSON." },
    };
  }

  let envelope: WebhookEnvelope;
  try {
    envelope = unwrapEnvelope(parsedBody);
  } catch (error) {
    if (error instanceof UnsupportedEventError) {
      return {
        httpStatus: 422,
        body: { ok: false, error: "unsupported_event", message: error.message },
      };
    }
    if (error instanceof EventValidationError) {
      return {
        httpStatus: 400,
        body: { ok: false, error: "invalid_envelope", message: error.message, issues: error.issues },
      };
    }
    throw error;
  }

  const { eventId, eventType, transport } = envelope;
  const eventRowId = await claimEvent(envelope, signatureStatus, toJsonRecord(parsedBody));

  if (!eventRowId) {
    const [existing] = await db
      .select({ id: webhookEvents.id, status: webhookEvents.status })
      .from(webhookEvents)
      .where(and(eq(webhookEvents.source, SOURCE), eq(webhookEvents.eventId, eventId)))
      .limit(1);
    return {
      httpStatus: 200,
      body: {
        ok: true,
        duplicate: true,
        eventId,
        eventRowId: existing?.id ?? null,
        status: existing?.status ?? "duplicate",
        message: "Event already ingested. Idempotent replay suppressed.",
      },
    };
  }

  const finish = (patch: Partial<typeof webhookEvents.$inferInsert>) =>
    db
      .update(webhookEvents)
      .set({ ...patch, processedAt: new Date() })
      .where(eq(webhookEvents.id, eventRowId));
  const identity = { eventId, eventRowId, eventType };

  try {
    const normalized = normalizeEvent(eventType, envelope.payload);
    // Saved before routing: a booking or past-due event running alongside looks for it.
    if (normalized.kind === "cancellation" || normalized.kind === "payment") {
      await db
        .update(webhookEvents)
        .set({ normalized: toJsonRecord(normalized) })
        .where(eq(webhookEvents.id, eventRowId));
    }
    const { routed, summary, matched } = await route(normalized, eventId);
    await finish({ status: "processed", routing: routed, normalized: toJsonRecord({ ...normalized, ...matched }) });
    return {
      httpStatus: 202,
      body: { ok: true, ...identity, transport, signature: signatureStatus, routed, summary },
    };
  } catch (error) {
    const invalid = error instanceof EventValidationError;
    const message = error instanceof Error ? error.message : String(error);
    if (!invalid) console.error("[pipeline] event processing failed", { eventId, eventType }, error);
    const stored = invalid ? fieldProblems(error) : message;
    await finish({ status: "failed", error: stored.slice(0, 1200), routing: invalid ? "invalid" : "none" });

    return {
      httpStatus: invalid ? 422 : 500,
      body: invalid
        ? { ok: false, ...identity, error: "validation_error", message, issues: error.issues }
        : {
            ok: false,
            ...identity,
            error: "processing_error",
            message: "Processing failed. The event is stored and a redelivery will retry it.",
          },
    };
  }
}
