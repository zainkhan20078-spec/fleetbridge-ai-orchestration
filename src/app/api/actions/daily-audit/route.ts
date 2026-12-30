/** POST /api/actions/daily-audit — the console's trigger for this job; needs a session. */
import { dailyAudit } from "../../cron/_jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(): Promise<Response> {
  return dailyAudit("manual");
}
