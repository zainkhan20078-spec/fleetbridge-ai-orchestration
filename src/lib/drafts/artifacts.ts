import { db } from "@/db";
import { artifacts } from "@/db/schema";
import type { DraftMetadata } from "@/lib/drafts/metadata";

type ArtifactKind = "gmail_draft" | "slack_message" | "sheets_row";

export type ArtifactRow = typeof artifacts.$inferSelect;

export async function recordArtifact(input: {
  runId: string | null;
  kind: ArtifactKind;
  provider: "google" | "slack";
  target: string;
  title: string;
  body: string;
  reference: string;
  url: string | null;
  mode: "live" | "simulated";
  metadata?: DraftMetadata;
  createdAt?: Date;
},
  executor: Pick<typeof db, "insert"> = db,
): Promise<ArtifactRow> {
  const [row] = await executor
    .insert(artifacts)
    .values({
      runId: input.runId,
      kind: input.kind,
      provider: input.provider,
      target: input.target,
      title: input.title,
      body: input.body,
      reference: input.reference,
      url: input.url,
      mode: input.mode,
      reviewStatus: input.kind === "gmail_draft" ? "pending" : "not_required",
      metadata: input.metadata ?? {},
      createdAt: input.createdAt,
    })
    .returning();
  return row;
}
