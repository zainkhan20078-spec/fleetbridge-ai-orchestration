import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { rowLimit } from "@/db/query";
import { artifacts, workflowRuns } from "@/db/schema";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import { ensureSeeded } from "@/lib/seed";
import type { RunRow } from "@/lib/workflows/runs";

export async function listRuns(
  filter: { limit?: number; module?: string; status?: string } = {},
): Promise<RunRow[]> {
  await ensureSeeded();
  return db
    .select()
    .from(workflowRuns)
    .where(
      and(
        filter.module ? eq(workflowRuns.module, filter.module) : undefined,
        filter.status ? eq(workflowRuns.status, filter.status) : undefined,
      ),
    )
    .orderBy(desc(workflowRuns.startedAt))
    .limit(rowLimit(filter.limit, 40));
}

export async function getRun(id: string): Promise<{
  run: RunRow | null;
  artifacts: ArtifactRow[];
}> {
  await ensureSeeded();
  const [run] = await db.select().from(workflowRuns).where(eq(workflowRuns.id, id)).limit(1);
  if (!run) return { run: null, artifacts: [] };
  const rows = await db
    .select()
    .from(artifacts)
    .where(eq(artifacts.runId, id))
    .orderBy(desc(artifacts.createdAt));
  return { run, artifacts: rows };
}
