/**
 * `npm start`: runs the standalone server from `next build`, which `next start`
 * does not support. Plain JavaScript so it needs no development dependencies.
 */
import { cpSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const standalone = path.join(root, ".next", "standalone");
const server = path.join(standalone, "server.js");

if (!existsSync(server)) {
  console.error("No production build found. Run `npm run build` first.");
  process.exit(1);
}

// The build leaves static assets out of the standalone folder.
for (const directory of [path.join(".next", "static"), "public"]) {
  const source = path.join(root, directory);
  if (existsSync(source)) cpSync(source, path.join(standalone, directory), { recursive: true });
}

// server.js moves into its own folder, so load the project's env files first.
// loadEnvFile never overrides, so the first file to define a variable wins.
for (const file of [".env.production.local", ".env.local", ".env.production", ".env"]) {
  const envFile = path.join(root, file);
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

// Shells and containers set HOSTNAME to the machine name, which is not a bind address.
process.env.HOSTNAME = process.env.HOST || "0.0.0.0";

await import(pathToFileURL(server).href);
