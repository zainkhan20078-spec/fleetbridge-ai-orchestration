/** GET /api/events — recent webhook deliveries with normalized routing state. */
import { ok, parseLimit } from "@/lib/api";
import { listEvents } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const events = await listEvents({
    limit: parseLimit(params.get("limit"), 40),
    status: params.get("status") || undefined,
    eventType: params.get("eventType") || undefined,
    q: params.get("q") || undefined,
  });
  return ok({ ok: true, count: events.length, events });
}
