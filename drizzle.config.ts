import "dotenv/config";
import { defineConfig } from "drizzle-kit";

const databaseUrl = process.env.DATABASE_URL;

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  // `generate` works from the schema alone; `push` and `studio` need a connection.
  ...(databaseUrl ? { dbCredentials: { url: databaseUrl } } : {}),
});
