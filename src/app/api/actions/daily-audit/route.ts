/** The console's button for this job: a session instead of CRON_SECRET. */
import { dailyAuditJob } from "../../_jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(): Promise<Response> {
  return dailyAuditJob("manual");
}
