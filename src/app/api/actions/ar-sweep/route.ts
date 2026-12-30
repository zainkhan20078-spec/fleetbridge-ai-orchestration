/** The console's button for this job: a session instead of CRON_SECRET. */
import { draftOverdueReminders } from "../../_jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(): Promise<Response> {
  return draftOverdueReminders("manual");
}
