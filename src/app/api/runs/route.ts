/** GET /api/runs — workflow execution ledger. */
import { ok, parseLimit } from "@/lib/api";
import { listRuns } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const runs = await listRuns({
    limit: parseLimit(params.get("limit"), 40),
    module: params.get("module") || undefined,
    status: params.get("status") || undefined,
  });
  return ok({ ok: true, count: runs.length, runs });
}
