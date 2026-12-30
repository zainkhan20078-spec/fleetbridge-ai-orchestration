import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { artifacts } from "@/db/schema";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import { isUuid } from "@/lib/uuid";

type ReviewInput = { decision: "approved" | "rejected"; note?: string; reviewer: string };

type ReviewResult =
  | { ok: true; artifact: ArtifactRow }
  | { ok: false; reason: "not_found" | "not_reviewable" | "already_reviewed" };

/** Records a human decision on a draft. It never sends anything. */
export async function reviewArtifact(id: string, input: ReviewInput): Promise<ReviewResult> {
  if (!isUuid(id)) return { ok: false, reason: "not_found" };

  // The status condition lives in the UPDATE so that two reviewers cannot both win.
  const [updated] = await db
    .update(artifacts)
    .set({
      reviewStatus: input.decision,
      reviewNote: input.note?.trim() || null,
      reviewedBy: input.reviewer,
      reviewedAt: new Date(),
    })
    .where(and(eq(artifacts.id, id), eq(artifacts.reviewStatus, "pending")))
    .returning();
  if (updated) return { ok: true, artifact: updated };

  const [existing] = await db
    .select({ reviewStatus: artifacts.reviewStatus })
    .from(artifacts)
    .where(eq(artifacts.id, id))
    .limit(1);
  if (!existing) return { ok: false, reason: "not_found" };
  return { ok: false, reason: existing.reviewStatus === "not_required" ? "not_reviewable" : "already_reviewed" };
}
