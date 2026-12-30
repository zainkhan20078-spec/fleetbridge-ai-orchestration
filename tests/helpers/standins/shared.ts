/** What the Google and Slack stand-ins have in common: a local server and switchable faults. */
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

/** A scripted answer to one request, for cases the named faults do not cover. */
export type Scripted = { status?: number; body?: unknown; headers?: Record<string, string>; delayMs?: number; drop?: boolean };
export type Answer = [status: number, body: unknown, headers?: Record<string, string>];

export function faultSwitches<K extends string>() {
  const active = new Map<K, number>();
  return {
    fault: (kind: K, times = 1): void => void (times > 0 ? active.set(kind, times) : active.delete(kind)),
    clearFaults: (): void => active.clear(),
    activeFaults: (): K[] => [...active.keys()],
    /** True when the fault applies to this request, using up one of its times. */
    take: (kind: K): boolean => {
      const left = active.get(kind) ?? 0;
      if (left <= 0) return false;
      if (left === 1) active.delete(kind);
      else active.set(kind, left - 1);
      return true;
    },
  };
}

export const need = (condition: unknown, what: string): void => {
  if (!condition) throw new Error(what);
};

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function listen(
  handle: (request: IncomingMessage, url: URL, raw: string) => Promise<Answer | "drop">,
  violations: string[],
  port = 0,
) {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      void (async () => {
        try {
          const host = String(request.headers["x-standin-host"] ?? request.headers.host);
          const answer = await handle(request, new URL(request.url!, `https://${host}`), Buffer.concat(chunks).toString("utf8"));
          if (answer === "drop") return void request.socket.destroy();
          const [status, body, headers] = answer;
          response.writeHead(status, { "content-type": typeof body === "string" ? "text/plain" : "application/json", ...headers });
          response.end(typeof body === "string" ? body : JSON.stringify(body));
        } catch (error) {
          violations.push((error as Error).message);
          response.writeHead(400).end("standin_violation");
        }
      })();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: (): Promise<void> => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
