/**
 * Drafts reminders for overdue invoices. Safe to repeat: an invoice with a reminder is left out.
 * Auth: `Authorization: Bearer <CRON_SECRET>`.
 */
import { authorizeCron } from "@/lib/http";
import { draftOverdueReminders } from "../../_jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

async function handle(request: Request): Promise<Response> {
  const auth = authorizeCron(request);
  return auth.ok ? draftOverdueReminders("cron") : auth.response;
}

export const GET = handle;
export const POST = handle;
