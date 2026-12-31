import { and, asc, count, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { rowLimit, search } from "@/db/query";
import { artifacts } from "@/db/schema";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import { ensureSeeded } from "@/lib/seed";

export async function listArtifacts(
  filter: { limit?: number; kind?: string; reviewStatus?: string; q?: string; order?: "oldest" | "newest" } = {},
): Promise<ArtifactRow[]> {
  await ensureSeeded();
  return db
    .select()
    .from(artifacts)
    .where(
      and(
        filter.kind ? eq(artifacts.kind, filter.kind) : undefined,
        filter.reviewStatus ? eq(artifacts.reviewStatus, filter.reviewStatus) : undefined,
        search(filter.q, [artifacts.title, artifacts.body, artifacts.target, artifacts.reference]),
      ),
    )
    .orderBy(filter.order === "oldest" ? asc(artifacts.createdAt) : desc(artifacts.createdAt))
    .limit(rowLimit(filter.limit, 60));
}

export async function countArtifacts(): Promise<{
  total: number;
  byKind: Record<string, number>;
  pendingReview: number;
  byReviewStatus: Record<string, number>;
}> {
  await ensureSeeded();
  const rows = await db
    .select({ kind: artifacts.kind, reviewStatus: artifacts.reviewStatus, value: count() })
    .from(artifacts)
    .groupBy(artifacts.kind, artifacts.reviewStatus);
  const tally = (key: "kind" | "reviewStatus") =>
    rows.reduce<Record<string, number>>((totals, row) => {
      totals[row[key]] = (totals[row[key]] ?? 0) + row.value;
      return totals;
    }, {});
  const byReviewStatus = tally("reviewStatus");
  return {
    total: rows.reduce((sum, row) => sum + row.value, 0),
    byKind: tally("kind"),
    pendingReview: byReviewStatus.pending ?? 0,
    byReviewStatus,
  };
}

export async function getArtifact(id: string): Promise<ArtifactRow | null> {
  await ensureSeeded();
  const [row] = await db.select().from(artifacts).where(eq(artifacts.id, id)).limit(1);
  return row ?? null;
}
