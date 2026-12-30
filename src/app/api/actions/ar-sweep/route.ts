/** POST /api/actions/ar-sweep — the console's trigger for this job; needs a session. */
import { arEscalationSweep } from "../../cron/_jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(): Promise<Response> {
  return arEscalationSweep("manual");
}
