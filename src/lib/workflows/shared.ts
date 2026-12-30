/**
 * Shared workflow primitives: run lifecycle accounting and knowledge loading.
 */
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { knowledgeDocuments, workflowRuns } from "@/db/schema";
import { ensureSeeded } from "@/lib/bootstrap";
import type { ClaudeMeta } from "@/lib/claude/client";
import type { KnowledgeContext } from "@/lib/claude/prompts";
import { INTEGRATION_STATUS } from "@/lib/config";

export type RunMode = "live" | "simulated" | "degraded";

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

const isIntegrationError = (error: unknown): error is Error =>
  error instanceof Error && error.name.endsWith("IntegrationError");

export function noteClaude(connections: Connections, meta: ClaudeMeta): void {
  if (meta.mode !== "simulated") connections.Claude = meta.unreachable ? meta.error : null;
}

const spent = (meta: ClaudeMeta) => ({
  model: meta.model,
  latencyMs: meta.latencyMs,
  inputTokens: meta.inputTokens,
  outputTokens: meta.outputTokens,
  retries: meta.retries,
});
export type WorkflowModule = "A" | "B" | "C";
export type RunRecord = typeof workflowRuns.$inferSelect;

export async function startRun(input: {
  module: WorkflowModule;
  trigger: "webhook" | "cron" | "manual";
  eventId?: string | null;
}): Promise<RunRecord> {
  const [row] = await db
    .insert(workflowRuns)
    .values({
      module: input.module,
      trigger: input.trigger,
      eventId: input.eventId ?? null,
      status: "running",
      mode: "simulated",
    })
    .returning();
  return row;
}

export async function finishRun(
  runId: string,
  input: {
    summary: string;
    meta: ClaudeMeta;
    output?: Record<string, unknown>;
    connections?: Connections;
    /** Something that went wrong without failing the run. */
    problem?: string | null;
  },
): Promise<void> {
  await db
    .update(workflowRuns)
    .set({
      status: "succeeded",
      mode: input.meta.mode,
      ...spent(input.meta),
      summary: input.summary,
      error: [input.meta.error, input.problem].filter(Boolean).join(" ") || null,
      output: { ...input.output, connections: input.connections ?? {} },
      finishedAt: new Date(),
    })
    .where(eq(workflowRuns.id, runId));
}

export async function failRun(
  runId: string,
  error: unknown,
  summary?: string,
  known: { meta?: ClaudeMeta; connections?: Connections } = {},
): Promise<void> {
  const { meta, connections = {} } = known;
  // "Simulated" would be untrue of a run that a connected service failed.
  const connected = isIntegrationError(error) || Object.values(INTEGRATION_STATUS).some(Boolean);
  const mode = !meta ? (connected ? "none" : "simulated") : meta.mode === "simulated" && connected ? "template" : meta.mode;
  const message = error instanceof Error ? error.message : String(error);
  await db
    .update(workflowRuns)
    .set({
      status: "failed",
      mode,
      ...(meta ? spent(meta) : {}),
      output: { connections },
      error: message.slice(0, 1200),
      summary: summary ?? "Workflow failed during execution.",
      finishedAt: new Date(),
    })
    .where(eq(workflowRuns.id, runId));
}

export async function skipRun(
  runId: string,
  summary: string,
  output?: Record<string, unknown>,
): Promise<void> {
  await db
    .update(workflowRuns)
    .set({ status: "skipped", summary, output: output ?? {}, finishedAt: new Date() })
    .where(eq(workflowRuns.id, runId));
}

/** Active Claude Project knowledge, ordered instructions first. */
export async function loadKnowledgeContext(): Promise<KnowledgeContext[]> {
  await ensureSeeded();
  const rows = await db
    .select({
      slug: knowledgeDocuments.slug,
      name: knowledgeDocuments.name,
      xmlContent: knowledgeDocuments.xmlContent,
      category: knowledgeDocuments.category,
    })
    .from(knowledgeDocuments)
    .where(eq(knowledgeDocuments.isActive, true))
    .orderBy(asc(knowledgeDocuments.category), asc(knowledgeDocuments.slug));

  return rows.map((row) => ({ slug: row.slug, name: row.name, xmlContent: row.xmlContent }));
}

