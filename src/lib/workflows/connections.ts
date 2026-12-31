import { and, desc, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { since24h } from "@/db/query";
import { workflowRuns } from "@/db/schema";
import type { ClaudeMeta } from "@/lib/claude/client";
import { SLACK_CONFIG } from "@/lib/config";
import { ensureSeeded } from "@/lib/seed";

// The two Slack webhooks fail separately, so each is its own service.
export type Service = "Claude" | "Gmail" | "Google Sheets" | "Slack, invoice alerts" | "Slack, daily audit";

/** What a run found out about the services it called: null worked, text says what to do. */
export type Connections = Partial<Record<Service, string | null>>;

/** Calls a delivery service and notes how it went. A simulated delivery says nothing about it. */
export async function attempt<T extends { mode: string }>(
  connections: Connections,
  service: Service,
  call: () => Promise<T>,
): Promise<T> {
  try {
    const result = await call();
    if (result.mode === "live") connections[service] = null;
    return result;
  } catch (error) {
    if (isIntegrationError(error)) connections[service] = error.message;
    throw error;
  }
}

export const isIntegrationError = (error: unknown): error is Error =>
  error instanceof Error && error.name.endsWith("IntegrationError");

export function noteClaude(connections: Connections, meta: ClaudeMeta): void {
  if (meta.mode !== "simulated") connections.Claude = meta.unreachable ? meta.error : null;
}

export type ConnectionProblem = { service: Service; advice: string; since: Date; runId: string };

const SERVICES: Service[] = ["Claude", "Gmail", "Google Sheets", "Slack, invoice alerts", "Slack, daily audit"];

const SLACK_USES: Service[] = ["Slack, invoice alerts", "Slack, daily audit"];

/** Services whose latest call in the last day failed. The next call that works clears one. */
export async function getConnectionProblems(): Promise<ConnectionProblem[]> {
  await ensureSeeded();
  const runs = await db
    .select({
      id: workflowRuns.id,
      finishedAt: workflowRuns.finishedAt,
      connections: sql<Connections>`${workflowRuns.output}->'connections'`,
    })
    .from(workflowRuns)
    .where(and(gte(workflowRuns.startedAt, since24h()), sql`${workflowRuns.output}->'connections' <> '{}'::jsonb`))
    .orderBy(desc(workflowRuns.finishedAt));

  // With one webhook for both, a post that works proves it for both.
  const shared = Boolean(SLACK_CONFIG.arWebhookUrl) && SLACK_CONFIG.arWebhookUrl === SLACK_CONFIG.dispatchWebhookUrl;

  return SERVICES.flatMap((service) => {
    const proof = shared && SLACK_USES.includes(service) ? SLACK_USES : [service];
    const worked = runs.findIndex((run) => proof.some((name) => run.connections[name] === null));
    const failures = runs.slice(0, worked === -1 ? runs.length : worked).filter((run) => run.connections[service]);
    if (failures.length === 0) return [];
    const [latest] = failures;
    return [{ service, advice: latest.connections[service]!, since: failures.at(-1)!.finishedAt!, runId: latest.id }];
  });
}
