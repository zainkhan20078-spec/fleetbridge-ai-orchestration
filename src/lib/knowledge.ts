import { eq } from "drizzle-orm";
import { db } from "@/db";
import { knowledgeDocuments, knowledgeRevisions } from "@/db/schema";

/** Replaces a document's text, keeping the outgoing version as a revision. */
export async function updateKnowledge(
  slug: string,
  xmlContent: string,
): Promise<typeof knowledgeDocuments.$inferSelect | null> {
  return db.transaction(async (tx) => {
    // Row lock: concurrent saves would otherwise archive the same version twice.
    const [current] = await tx
      .select()
      .from(knowledgeDocuments)
      .where(eq(knowledgeDocuments.slug, slug))
      .for("update");
    if (!current) return null;

    await tx
      .insert(knowledgeRevisions)
      .values({ slug, version: current.version, xmlContent: current.xmlContent });

    const [updated] = await tx
      .update(knowledgeDocuments)
      .set({ xmlContent, version: current.version + 1, updatedAt: new Date() })
      .where(eq(knowledgeDocuments.id, current.id))
      .returning();
    return updated;
  });
}
