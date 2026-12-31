import { ok } from "@/lib/http";
import { getDashboardMetrics } from "@/lib/metrics";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const metrics = await getDashboardMetrics();
  return ok({ ok: true, metrics, generatedAt: new Date().toISOString() });
}
