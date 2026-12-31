import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { readdirSync, readFileSync } from "node:fs";
import { Pool } from "pg";
import { describe, expect, it } from "vitest";
import { startDemoDatabase } from "../../../scripts/dev/demo-db";

describe("demo database", () => {
  it("applies the migrations and serves queries over the socket", async () => {
    const database = await startDemoDatabase();
    const pool = new Pool({ connectionString: database.url, max: 1 });
    try {
      const { rows } = await pool.query<{ table_name: string }>(
        "select table_name from information_schema.tables where table_schema = 'public'",
      );
      expect(rows.map((row) => row.table_name)).toEqual(
        expect.arrayContaining(["artifacts", "invoices", "knowledge_revisions", "webhook_events"]),
      );

      // Parameterised queries issued together must queue, not corrupt each other.
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) => pool.query<{ n: number }>("select $1::int as n", [i])),
      );
      expect(results.map((result) => result.rows[0].n)).toEqual(Array.from({ length: 20 }, (_, i) => i));

      const inserted = await pool.query(
        `insert into artifacts (kind, provider, target, title, body, reference)
         values ('gmail_draft', 'google', 'drafts', 't', 'b', 'r') returning review_status`,
      );
      expect(inserted.rows[0].review_status).toBe("not_required");
    } finally {
      await pool.end();
      await database.stop();
    }
  });

  it("upgrades a database whose tables were created before migrations existed", async () => {
    const db = await PGlite.create();
    try {
      const baseline = readdirSync("drizzle").find((file) => file.startsWith("0000_"));
      for (const statement of readFileSync(`drizzle/${baseline}`, "utf8").split("--> statement-breakpoint")) {
        await db.exec(statement);
      }
      await migrate(drizzle(db), { migrationsFolder: "drizzle" });
      await db.query("select review_status from artifacts");
      await db.query("select slug, version from knowledge_revisions");
    } finally {
      await db.close();
    }
  });
});
