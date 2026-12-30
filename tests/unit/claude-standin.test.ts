/** The stand-in's two answer modes, driven by the app's own prompt builders and client. */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  arDraftSchema,
  buildArEscalationPrompt,
  buildDailyAuditPrompt,
  buildQuoteDraftPrompt,
  dispatchAuditSchema,
  quoteDraftSchema,
} from "@/lib/claude/prompts";
import { normalizeEvent } from "@/lib/events";
import { calculateQuote } from "@/lib/pricing";
import { nativeQuote, RULES } from "../helpers/fixtures";
import { startAnthropicStandin, type StandinOptions } from "../helpers/standins/anthropic";

vi.mock("@/db", () => ({ db: {} }));

let stop: (() => Promise<void>) | undefined;
afterEach(async () => {
  await stop?.();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const start = async (options: StandinOptions) => {
  const standin = await startAnthropicStandin(options);
  stop = standin.stop;
  for (const [key, value] of Object.entries(standin.env)) vi.stubEnv(key, value);
  vi.resetModules();
  return { standin, client: await import("@/lib/claude/client") };
};

const quote = (payload: Record<string, unknown>, type: "Quote.Requested" | "Reservation.Created") => {
  const event = normalizeEvent(type, nativeQuote(payload).payload);
  if (event.kind !== "quote") throw new Error("not a quote");
  const breakdown = calculateQuote(
    {
      pickupLocation: event.pickupLocation.raw,
      dropoffLocation: event.dropoffLocation.raw,
      vehicleTypeRequested: event.vehicleTypeRequested,
      tripType: event.tripType,
      quotedFare: event.quotedFare,
      passengers: event.passengers,
    },
    RULES,
  );
  return { prompt: buildQuoteDraftPrompt(event, breakdown), schema: quoteDraftSchema(breakdown, event.eventType, event) };
};

const invoice = {
  corporateName: "Smith & Sons",
  billingContactEmail: "ap@smith.test",
  invoiceNumber: "INV-7",
  balanceDue: 1234.5,
  daysPastDue: 60,
  dueDate: "2026-10-31",
  paymentInstructions: "Wire to A&B Bank; add $25.00 for international wires.",
};

const batch = {
  windowStart: "2026-12-29T08:00:00Z",
  windowEnd: "2026-12-30T08:00:00Z",
  inquiries: [],
  phone_transcripts: [],
  shifts: [
    { driver_id: "D1", driver_name: "A. Delgado", trips_completed: 3, total_revenue: 300, incident_flags: ["Late arrival"], completed_at: "" },
  ],
  totals: { total_trips: 3, revenue: 300, inquiries: 0, average_response_seconds: 0 },
  operational_context: { quotes_processed: 1, drafts_created: 1, ar_escalations: 0, failed_events: 0 },
};

describe("answers built from the request", () => {
  it.each([
    ["a matching quote", () => quote({}, "Quote.Requested")],
    ["a fare mismatch", () => quote({ quoted_fare: 90 }, "Quote.Requested")],
    ["a reservation with no flight", () => quote({ flight_number: "" }, "Reservation.Created")],
    ["an unknown vehicle", () => quote({ vehicle_type_requested: "Hovercraft" }, "Quote.Requested")],
    ["a reminder", () => ({ prompt: buildArEscalationPrompt(invoice), schema: arDraftSchema(invoice) })],
    ["a daily audit", () => ({ prompt: buildDailyAuditPrompt(batch), schema: dispatchAuditSchema })],
  ])("passes the app's checks for %s", async (_name, build) => {
    const { client, standin } = await start({ dir: "" });
    const { prompt, schema } = build();
    const result = await client.runClaudeJson<unknown>({ system: "s", prompt, schema, fallback: () => null });
    expect(standin.rejected).toEqual([]);
    expect(result.meta.error).toBeNull();
    expect(result.meta.mode).toBe("live");
    expect(standin.log).toMatchObject([{ status: 200, response: { type: "message" } }]);
    expect(standin.url).toMatch(/^http:\/\/127\.0\.0\.1:/);
  });

  it.each([
    ["auth", /API key/],
    ["refusal", /declined/],
    ["max_tokens", /cut off/],
    ["invalid_json", /not valid JSON/],
  ] as const)("can be made to fail: %s", async (kind, words) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { client, standin } = await start({ dir: "" });
    standin.fault(kind);
    const result = await client.runClaudeJson({ system: "s", prompt: "p", schema: dispatchAuditSchema, fallback: () => null as never });
    expect(result.meta.error).toMatch(words);
  });
});

describe("bridge", () => {
  const dir = () => mkdtempSync(join(tmpdir(), "claude-bridge-"));

  it("writes the request and returns answer.txt", async () => {
    const root = dir();
    const { client, standin } = await start({ dir: root });
    expect(Number(standin.env.CLAUDE_TIMEOUT_MS)).toBeGreaterThan(120_000);
    const { prompt, schema } = quote({}, "Quote.Requested");
    const pending = client.runClaudeJson<unknown>({ system: "sys", prompt, schema, fallback: () => null });
    const file = join(root, "1", "request.json");
    await vi.waitFor(() => expect(existsSync(file)).toBe(true), { timeout: 5000 });
    const written = JSON.parse(readFileSync(file, "utf8"));
    expect(written).toMatchObject({ system: "sys", prompt, model: "claude-sonnet-5-6" });
    expect(written.parameters.max_tokens).toBeGreaterThan(0);
    writeFileSync(join(root, "1", "answer.txt"), "not JSON");
    expect((await pending).meta.error).toMatch(/not valid JSON/);
    rmSync(root, { recursive: true, force: true });
  });

  it("retries on the same folder and then gives up", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("CLAUDE_MAX_RETRIES", "1");
    vi.stubEnv("CLAUDE_BASE_BACKOFF_MS", "1");
    const root = dir();
    const { client, standin } = await start({ dir: root, answerTimeoutMs: 150 });
    const result = await client.runClaudeJson({ system: "s", prompt: "p", schema: dispatchAuditSchema, fallback: () => null as never });
    expect(standin.requests).toHaveLength(2);
    expect(existsSync(join(root, "2"))).toBe(false);
    expect(result.meta.error).toMatch(/overloaded/);
    rmSync(root, { recursive: true, force: true });
  });
});
