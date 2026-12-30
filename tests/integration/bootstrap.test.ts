import "../helpers/db";
import { expect, it, vi } from "vitest";
import { db } from "@/db";
import { communicationLogs, invoices, knowledgeDocuments, pricingRules, shifts } from "@/db/schema";

it("seeds configuration but no sample operations without demo data", async () => {
  vi.stubEnv("SEED_DEMO_DATA", "false");
  const { ensureSeeded } = await import("@/lib/bootstrap");
  await ensureSeeded();
  expect((await db.select().from(pricingRules)).length).toBeGreaterThan(0);
  expect((await db.select().from(knowledgeDocuments)).length).toBeGreaterThan(0);
  expect(await db.select().from(invoices)).toEqual([]);
  expect(await db.select().from(shifts)).toEqual([]);
  expect(await db.select().from(communicationLogs)).toEqual([]);
});
