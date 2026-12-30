import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { knowledgeDocuments, knowledgeRevisions } from "@/db/schema";
import type { KnowledgeContext } from "@/lib/claude/system-prompt";
import { ensureSeeded } from "@/lib/seed";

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

export async function listKnowledge(): Promise<Array<typeof knowledgeDocuments.$inferSelect>> {
  await ensureSeeded();
  return db
    .select()
    .from(knowledgeDocuments)
    .orderBy(knowledgeDocuments.category, knowledgeDocuments.name);
}

export async function listKnowledgeRevisions(
  slug: string,
): Promise<Array<typeof knowledgeRevisions.$inferSelect>> {
  await ensureSeeded();
  return db
    .select()
    .from(knowledgeRevisions)
    .where(eq(knowledgeRevisions.slug, slug))
    .orderBy(desc(knowledgeRevisions.version));
}
