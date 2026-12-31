import { fail, ok } from "@/lib/http";
import { listKnowledgeRevisions } from "@/lib/knowledge/documents";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const slug = new URL(request.url).searchParams.get("slug")?.trim();
  if (!slug) return fail("invalid_query", "slug is required.", 422);
  return ok({ ok: true, revisions: await listKnowledgeRevisions(slug) });
}
