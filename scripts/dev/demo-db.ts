/** An in-process Postgres (PGlite) reachable over TCP, for the demo and its test. */
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";

export async function startDemoDatabase(dataDir?: string, port = 0): Promise<{ url: string; stop: () => Promise<void> }> {
  const db = await PGlite.create(dataDir);
  await migrate(drizzle(db), { migrationsFolder: path.resolve(__dirname, "../../drizzle") });

  // PGlite is one session shared by all sockets. The server allows only one
  // socket by default and rejects the rest, so leave room for reconnects. The
  // app is also capped to a single connection (DATABASE_POOL_MAX=1) because
  // interleaving two clients' extended-protocol messages can corrupt queries.
  const server = new PGLiteSocketServer({ db, host: "127.0.0.1", port, maxConnections: 10 });
  await server.start();

  return {
    url: `postgresql://postgres:postgres@${server.getServerConn()}/postgres?sslmode=disable`,
    stop: async () => {
      await server.stop();
      await db.close();
    },
  };
}
