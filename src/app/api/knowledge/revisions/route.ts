/** GET /api/knowledge/revisions?slug= — earlier versions of a document, newest first. */
import { fail, ok } from "@/lib/api";
import { listKnowledgeRevisions } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const slug = new URL(request.url).searchParams.get("slug")?.trim();
  if (!slug) return fail("invalid_query", "slug is required.", 422);
  return ok({ ok: true, revisions: await listKnowledgeRevisions(slug) });
}
