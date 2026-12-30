import "../../helpers/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { knowledgeDocuments, knowledgeRevisions } from "@/db/schema";
import { listKnowledgeRevisions, updateKnowledge } from "@/lib/knowledge/documents";
import { ensureSeeded } from "@/lib/seed";

beforeAll(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("knowledge", () => {
  it("keeps each outgoing version as a revision", async () => {
    await ensureSeeded();
    const [doc] = await db.select().from(knowledgeDocuments);
    await updateKnowledge(doc.slug, "<a>second</a>");
    const latest = await updateKnowledge(doc.slug, "<a>third</a>");
    expect(latest).toMatchObject({ version: doc.version + 2, xmlContent: "<a>third</a>" });
    const revisions = await listKnowledgeRevisions(doc.slug);
    expect(revisions.map((row) => [row.version, row.xmlContent])).toEqual([
      [doc.version + 1, "<a>second</a>"],
      [doc.version, doc.xmlContent],
    ]);
    expect(await updateKnowledge("missing", "<a/>")).toBeNull();
    expect(await db.select().from(knowledgeRevisions)).toHaveLength(2);
  });
});

describe("saving from the console", () => {
  it("rejects short knowledge text in plain words", async () => {
    const { PUT } = await import("@/app/api/knowledge/route");
    const response = await PUT(
      new Request("http://localhost/api/knowledge", { method: "PUT", body: JSON.stringify({ slug: "a", xmlContent: "x" }) }),
    );
    expect((await response.json()).message).toBe("The text must be at least 40 characters.");
  });

});
