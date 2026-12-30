/**
 * GET|POST /api/cron/ar-escalation
 *
 * Sweeps open receivables past the escalation threshold through Invoice reminders. Safe to
 * repeat: escalated invoices are excluded.
 *
 * Auth: `Authorization: Bearer <CRON_SECRET>`.
 */
import { authorizeCron } from "@/lib/api";
import { arEscalationSweep } from "../_jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

async function handle(request: Request): Promise<Response> {
  const auth = authorizeCron(request);
  return auth.ok ? arEscalationSweep("cron") : auth.response;
}

export const GET = handle;
export const POST = handle;
