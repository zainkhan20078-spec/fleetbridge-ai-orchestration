import { db } from "@/db";
import { pricingRules } from "@/db/schema";
import { normalizeRule, type PricingRule } from "@/lib/bookings/rates";
import { ensureSeeded } from "@/lib/seed";

/** Active rules from Postgres, cached briefly. Seeds first: a webhook may be the first request. */
let cachedRules: { at: number; rules: PricingRule[] } | null = null;

export async function getPricingRules(): Promise<PricingRule[]> {
  if (cachedRules && Date.now() - cachedRules.at < 30_000) return cachedRules.rules;
  await ensureSeeded();
  const rows = await db.select().from(pricingRules);
  const rules = rows.filter((row) => row.isActive).map(normalizeRule);
  cachedRules = { at: Date.now(), rules };
  return rules;
}

export async function listPricingRules(): Promise<Array<typeof pricingRules.$inferSelect>> {
  await ensureSeeded();
  return db.select().from(pricingRules).orderBy(pricingRules.vehicleClass);
}
