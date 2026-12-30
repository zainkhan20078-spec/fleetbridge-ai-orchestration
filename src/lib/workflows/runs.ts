import { eq } from "drizzle-orm";
import { db } from "@/db";
import { workflowRuns } from "@/db/schema";
import type { ClaudeMeta } from "@/lib/claude/client";
import { INTEGRATION_STATUS } from "@/lib/config";
import { type Connections, isIntegrationError } from "@/lib/workflows/connections";
import type { WorkflowName } from "@/lib/workflows/names";

export type RunMode = "live" | "simulated" | "degraded";

const spent = (meta: ClaudeMeta) => ({
  model: meta.model,
  latencyMs: meta.latencyMs,
  inputTokens: meta.inputTokens,
  outputTokens: meta.outputTokens,
  retries: meta.retries,
});

export type RunRow = typeof workflowRuns.$inferSelect;

export async function startRun(input: {
  module: WorkflowName;
  trigger: "webhook" | "cron" | "manual";
  eventId?: string | null;
}): Promise<RunRow> {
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
