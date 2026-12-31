import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startDemoDatabase } from "../../../scripts/dev/demo-db";

let database: Awaited<ReturnType<typeof startDemoDatabase>>;

beforeAll(async () => {
  database = await startDemoDatabase();
  vi.stubEnv("DATABASE_URL", database.url);
  vi.stubEnv("DATABASE_POOL_MAX", "1");
});

afterAll(async () => {
  await (await import("@/db")).pool.end();
  await database.stop();
  vi.unstubAllEnvs();
});

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = () => new Request("http://localhost:3000/api", { method: "POST" });
const unknownId = "00000000-0000-4000-8000-000000000000";

describe("marking an invoice paid", () => {
  it("resolves it once, then refuses a second payment and escalation", async () => {
    const { db } = await import("@/db");
    const { invoices } = await import("@/db/schema");
    const { POST: paid } = await import("@/app/api/invoices/[id]/paid/route");
    const { POST: escalate } = await import("@/app/api/invoices/[id]/escalate/route");
    const [row] = await db
      .insert(invoices)
      .values({
        externalId: "test-1",
        invoiceNumber: "INV-1",
        corporateName: "Example Co",
        billingContactEmail: "billing@example.com",
        balanceDue: "100.00",
        daysPastDue: 45,
      })
      .returning();

    const first = await paid(post(), params(row.id));
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ ok: true, invoice: { id: row.id, status: "resolved" } });

    const second = await paid(post(), params(row.id));
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: "already_paid" });

    const escalation = await escalate(post(), params(row.id));
    expect(escalation.status).toBe(409);
    const [stored] = await db.select().from(invoices).where(eq(invoices.id, row.id));
    expect(stored.status).toBe("resolved");
  });

  it.each(["abc", unknownId])("answers 404 for %s", async (id) => {
    const { POST } = await import("@/app/api/invoices/[id]/paid/route");
    expect((await POST(post(), params(id))).status).toBe(404);
  });
});
