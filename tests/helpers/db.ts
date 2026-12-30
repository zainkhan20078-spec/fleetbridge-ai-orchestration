/**
 * Replaces "@/db" with an in-process Postgres. Import this module before anything
 * that touches the database: vi.mock is hoisted only within this file.
 */
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, vi } from "vitest";

const holder = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("@/db", () => ({
  get db() {
    return holder.db;
  },
}));

beforeAll(async () => {
  const db = drizzle(new PGlite());
  await migrate(db, { migrationsFolder: "drizzle" });
  holder.db = db;
});
