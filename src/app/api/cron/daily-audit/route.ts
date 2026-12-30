/**
 * GET|POST /api/cron/daily-audit
 *
 * Runs the Daily audit over the trailing window and records it in Sheets and Slack.
 *
 * Auth: `Authorization: Bearer <CRON_SECRET>`.
 */
import { authorizeCron } from "@/lib/api";
import { dailyAudit } from "../_jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

async function handle(request: Request): Promise<Response> {
  const auth = authorizeCron(request);
  return auth.ok ? dailyAudit("cron") : auth.response;
}

export const GET = handle;
export const POST = handle;
