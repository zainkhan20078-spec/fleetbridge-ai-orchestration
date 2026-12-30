/**
 * Idempotent runtime bootstrap.
 *
 * Pricing rules and knowledge artifacts are configuration and are always seeded.
 * Sample shifts, receivables and communications are seeded only for demos: the
 * AR sweep would act on sample invoices in a real database.
 * The work happens once per process and every insert is conflict-guarded.
 */
import { count } from "drizzle-orm";
import { db } from "@/db";
import {
  communicationLogs,
  invoices,
  knowledgeDocuments,
  pricingRules,
  shifts,
} from "@/db/schema";
import { SEED_CONFIG } from "@/lib/config";
import { COMMUNICATION_SEED, KNOWLEDGE_SEED, PRICING_SEED } from "@/lib/seed-data";

type SeedGlobal = typeof globalThis & { __liverylineSeeded?: Promise<void> };
const globalForSeed = globalThis as SeedGlobal;

async function seedConfiguration(): Promise<void> {
  await db.insert(pricingRules).values(PRICING_SEED).onConflictDoNothing({
    target: pricingRules.vehicleClass,
  });

  await db
    .insert(knowledgeDocuments)
    .values(
      KNOWLEDGE_SEED.map((doc) => ({
        slug: doc.slug,
        name: doc.name,
        category: doc.category,
        description: doc.description,
        xmlContent: doc.xmlContent,
      })),
    )
    .onConflictDoNothing({ target: knowledgeDocuments.slug });

}

async function seedSampleOperations(): Promise<void> {
  const [commsCount] = await db.select({ value: count() }).from(communicationLogs);
  if ((commsCount?.value ?? 0) === 0) {
    await db.insert(communicationLogs).values(
      COMMUNICATION_SEED.map((entry) => ({
        channel: entry.channel,
        customerName: entry.customerName,
        subject: entry.subject,
        content: entry.content,
        responseTimeSeconds: entry.responseTimeSeconds,
        receivedAt: new Date(Date.now() - entry.minutesAgo * 60 * 1000),
      })),
    );
  }

  const now = Date.now();
  await db
    .insert(shifts)
    .values([
      {
        externalId: "seed-shift-001",
        driverId: "DRV-204",
        driverName: "A. Delgado",
        tripsCompleted: 8,
        totalRevenue: "1640.00",
        incidentFlags: ["Late arrival: I-15 closure, guest notified"],
        completedAt: new Date(now - 9 * 60 * 60 * 1000),
      },
      {
        externalId: "seed-shift-002",
        driverId: "DRV-118",
        driverName: "M. Cardenas",
        tripsCompleted: 11,
        totalRevenue: "2285.50",
        incidentFlags: [],
        completedAt: new Date(now - 14 * 60 * 60 * 1000),
      },
      {
        externalId: "seed-shift-003",
        driverId: "DRV-077",
        driverName: "T. Okonkwo",
        tripsCompleted: 6,
        totalRevenue: "1310.00",
        incidentFlags: ["Waiting time exceeded 60 minutes, billed per policy"],
        completedAt: new Date(now - 21 * 60 * 60 * 1000),
      },
    ])
    .onConflictDoNothing({ target: shifts.externalId });

  await db
    .insert(invoices)
    .values([
      {
        externalId: "seed-invoice-001",
        invoiceNumber: "PSS-2026-0391",
        corporateName: "Red Rock Gaming Group",
        billingContactEmail: "accounts.payable@redrockgaming.example",
        balanceDue: "8420.50",
        daysPastDue: 47,
        dueDate: new Date(now - 47 * 24 * 60 * 60 * 1000),
        status: "tracked",
      },
      {
        externalId: "seed-invoice-002",
        invoiceNumber: "PSS-2026-0422",
        corporateName: "Summit Hospitality Trust",
        billingContactEmail: "ap@summithospitality.example",
        balanceDue: "1290.00",
        daysPastDue: 12,
        dueDate: new Date(now - 12 * 24 * 60 * 60 * 1000),
        status: "tracked",
      },
      {
        externalId: "seed-invoice-003",
        invoiceNumber: "PSS-2026-0318",
        corporateName: "Canyon Ridge Partners",
        billingContactEmail: "finance@canyonridge.example",
        balanceDue: "3175.75",
        daysPastDue: 83,
        dueDate: new Date(now - 83 * 24 * 60 * 60 * 1000),
        status: "tracked",
      },
    ])
    .onConflictDoNothing({ target: invoices.externalId });
}

async function seed(): Promise<void> {
  await seedConfiguration();
  if (SEED_CONFIG.demoData) await seedSampleOperations();
}

export function ensureSeeded(): Promise<void> {
  if (!globalForSeed.__liverylineSeeded) {
    globalForSeed.__liverylineSeeded = seed().catch((error) => {
      globalForSeed.__liverylineSeeded = undefined;
      throw error;
    });
  }
  return globalForSeed.__liverylineSeeded;
}
