import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ROUTING } from "@/lib/events/types";
import { WORKFLOW } from "@/lib/workflows/names";

const before = mkdtempSync(join(tmpdir(), "liveryline-migrations-"));
let db: PGlite;

beforeAll(async () => {
  // A copy of the migrations that stops short of the rename.
  cpSync("drizzle", before, { recursive: true });
  const journalPath = join(before, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: Array<{ idx: number }> };
  writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.filter((entry) => entry.idx < 2) }));

  db = await PGlite.create();
  await migrate(drizzle(db), { migrationsFolder: before });
  await db.exec(`
    insert into workflow_runs (module, trigger) values ('A', 'webhook'), ('B', 'cron'), ('C', 'manual');
    insert into webhook_events (event_id, event_type, payload, routing) values
      ('e1', 'Quote.Requested', '{}', 'module-a'),
      ('e2', 'Invoice.PastDue', '{}', 'module-b'),
      ('e3', 'Shift.Completed', '{}', 'shift-ingest');
    insert into artifacts (kind, provider, target, title, body, reference, metadata) values
      ('gmail_draft', 'google', 't', 'a', 'b', 'r', '{"module":"A","total":135.6}'),
      ('gmail_draft', 'google', 't', 'b', 'b', 'r', '{"module":"B"}'),
      ('sheets_row', 'google', 't', 'c', 'b', 'r', '{"module":"C"}'),
      ('slack_message', 'slack', 't', 'd', 'b', 'r', '{"channelResolved":"#ar-alerts"}'),
      ('slack_message', 'slack', 't', 'e', 'b', 'r', null);
  `);
  await migrate(drizzle(db), { migrationsFolder: "drizzle" });
});

afterAll(async () => {
  await db.close();
  rmSync(before, { recursive: true, force: true });
});

const column = async (query: string) => (await db.query<{ value: unknown }>(query)).rows.map((row) => row.value);

it("renames the workflow of every stored run", async () => {
  expect(await column("select module as value from workflow_runs order by trigger desc")).toEqual([
    WORKFLOW.bookingLetter,
    WORKFLOW.dailyAudit,
    WORKFLOW.invoiceReminder,
  ]);
});

it("renames where letters and reminders were routed, and nothing else", async () => {
  expect(await column("select routing as value from webhook_events order by event_id")).toEqual([
    ROUTING.bookingLetter,
    ROUTING.invoiceReminder,
    ROUTING.shiftSaved,
  ]);
});

it("renames the workflow inside draft metadata and keeps the other keys", async () => {
  expect(await column("select metadata as value from artifacts order by title")).toEqual([
    { module: WORKFLOW.bookingLetter, total: 135.6 },
    { module: WORKFLOW.invoiceReminder },
    { module: WORKFLOW.dailyAudit },
    { channelResolved: "#ar-alerts" },
    null,
  ]);
});
