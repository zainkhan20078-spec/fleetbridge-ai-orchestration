import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { DATABASE_CONFIG } from "@/lib/config";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const globalForDb = globalThis as typeof globalThis & { __dbPool?: Pool };

export const pool =
  globalForDb.__dbPool ?? new Pool({ connectionString: databaseUrl, max: DATABASE_CONFIG.poolMax });

// Dev reloads re-evaluate modules; reusing the pool stops connections piling up.
if (process.env.NODE_ENV !== "production") {
  globalForDb.__dbPool = pool;
}

export const db = drizzle(pool);
