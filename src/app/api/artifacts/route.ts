/** GET /api/artifacts — Gmail drafts, Slack messages and Sheets rows produced by the orchestrator. */
import { ok, parseLimit } from "@/lib/api";
import { listArtifacts } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const artifacts = await listArtifacts({
    limit: parseLimit(params.get("limit"), 60),
    kind: params.get("kind") || undefined,
    reviewStatus: params.get("reviewStatus") || undefined,
    q: params.get("q") || undefined,
  });
  return ok({ ok: true, count: artifacts.length, artifacts });
}
