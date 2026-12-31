import type { Metadata } from "next";
import { ActionButton } from "@/components/actions/action-button";
import { workflowName } from "@/components/labels";
import { PageHeader, Panel } from "@/components/ui/primitives";
import { TableScroll } from "@/components/ui/table-scroll";
import { RunsTable } from "@/components/workflows/runs-table";
import { listAudits } from "@/lib/audit/queries";
import { SECURITY_CONFIG, WORKFLOW_CONFIG } from "@/lib/config";
import { formatUsd } from "@/lib/money";
import { formatShortDateTime } from "@/lib/time";
import { WORKFLOW } from "@/lib/workflows/names";
import { listRuns } from "@/lib/workflows/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Workflows" };

const WORKFLOWS = [
  {
    module: WORKFLOW.bookingLetter,
    summary: "Writes a letter for each quote or booking request, with the fare worked out by the console.",
    starts: "A quote request or new reservation arrives.",
    produces: "A Gmail draft that waits for your decision. It is never sent.",
    fails: "If Claude cannot be reached, a template is used. If the run fails, the event is marked failed and can be replayed.",
  },
  {
    module: WORKFLOW.invoiceReminder,
    summary: "Writes a payment reminder for a corporate invoice that is well past due.",
    starts: `An invoice more than ${WORKFLOW_CONFIG.reminderAfterDays} days past due arrives, or someone checks overdue invoices.`,
    produces: "A Gmail draft and an alert in the accounts Slack channel.",
    fails: "The invoice is not marked escalated, so the next check tries it again.",
  },
  {
    module: WORKFLOW.dailyAudit,
    summary: "Reviews the last 24 hours of inquiries, calls and completed shifts.",
    starts: "The daily schedule runs, or someone runs it here.",
    produces: "A row in Google Sheets and a summary in the dispatch Slack channel.",
    fails: "If Claude cannot be reached, a template is used. If delivery fails, the run is marked failed.",
  },
] as const;

function auditFacts(audit: Awaited<ReturnType<typeof listAudits>>[number]): Array<[string, string]> {
  const kpis = audit.kpis;
  return [
    ["Tone, of 5", Number.parseFloat(audit.toneScore).toFixed(1)],
    ["Response time", audit.responseTimeGrade],
    ["Revenue", formatUsd(Number(kpis.revenue_estimate ?? 0))],
    ["Trips", String(kpis.total_trips ?? 0)],
    ["Flags", String(audit.anomalies.length)],
  ];
}

export default async function WorkflowsPage() {
  const [runsByModule, audits] = await Promise.all([
    Promise.all(WORKFLOWS.map((workflow) => listRuns({ module: workflow.module, limit: 6 }))),
    listAudits(10),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="Workflows" description="The three jobs the console runs, and how their recent runs went." />

      {WORKFLOWS.map((workflow, position) => {
        const runs = runsByModule[position];
        const name = workflowName(workflow.module);
        return (
          <Panel key={workflow.module} title={name} bodyClassName="">
            <div className="space-y-4 p-5">
              <p className="max-w-[68ch]">{workflow.summary}</p>
              <dl className="grid max-w-[82ch] gap-x-6 gap-y-1 sm:grid-cols-[max-content_minmax(0,1fr)] sm:gap-y-2">
                <dt className="text-slate">Starts when</dt>
                <dd className="mb-2 sm:mb-0">{workflow.starts}</dd>
                <dt className="text-slate">Produces</dt>
                <dd className="mb-2 sm:mb-0">{workflow.produces}</dd>
                <dt className="text-slate">If it fails</dt>
                <dd>{workflow.fails}</dd>
              </dl>
              <div className="flex flex-wrap items-start gap-2">
              {workflow.module === WORKFLOW.invoiceReminder ? (
                <ActionButton action={{ type: "check-overdue" }} label="Check overdue invoices" busyLabel="Checking invoices" />
              ) : workflow.module === WORKFLOW.dailyAudit ? (
                <ActionButton action={{ type: "audit" }} label="Run daily audit" busyLabel="Running audit" />
              ) : SECURITY_CONFIG.simulatorEnabled ? (
                <ActionButton
                  action={{ type: "sample", scenario: "quote-sedan" }}
                  label="Deliver a sample booking"
                  busyLabel="Delivering"
                />
              ) : null}
              </div>
            </div>
            <div className="border-t border-line">
              {runs.length === 0 ? (
                <p className="p-5 text-slate">No runs yet.</p>
              ) : (
                <RunsTable runs={runs} label={`${name}, recent runs`} />
              )}
            </div>
          </Panel>
        );
      })}

      <Panel title="Audit history" bodyClassName="">
        {audits.length === 0 ? (
          <p className="p-5 text-slate">No audits yet. Run the daily audit to create the first.</p>
        ) : (
          <>
          <ul aria-label="Audit history" className="divide-y divide-line sm:hidden">
            {audits.map((audit) => (
              <li key={audit.id} className="px-5 py-3 text-sm">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-bold">{formatShortDateTime(audit.auditDate)}</span>
                  <span>{Number.parseFloat(audit.overallScore).toFixed(1)} of 5 overall</span>
                </p>
                <p className="mt-1">{audit.narrative}</p>
                <dl className="mt-2 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 text-[13px]">
                  {auditFacts(audit).map(([label, value]) => (
                    <div key={label} className="contents">
                      <dt className="text-slate">{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <div className="max-sm:hidden">
          <TableScroll label="Audit history">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">Overall, of 5</th>
                  <th className="num">Tone, of 5</th>
                  <th>Response time</th>
                  <th className="num">Revenue</th>
                  <th className="num">Trips</th>
                  <th className="num">Flags</th>
                  <th>Summary</th>
                </tr>
              </thead>
              <tbody>
                {audits.map((audit) => {
                  const kpis = audit.kpis;
                  return (
                    <tr key={audit.id}>
                      <td className="whitespace-nowrap">{formatShortDateTime(audit.auditDate)}</td>
                      <td className="num">{Number.parseFloat(audit.overallScore).toFixed(1)}</td>
                      <td className="num">{Number.parseFloat(audit.toneScore).toFixed(1)}</td>
                      <td>{audit.responseTimeGrade}</td>
                      <td className="num">{formatUsd(Number(kpis.revenue_estimate ?? 0))}</td>
                      <td className="num">{String(kpis.total_trips ?? 0)}</td>
                      <td className="num">{audit.anomalies.length}</td>
                      <td className="min-w-[320px] max-w-[60ch]">{audit.narrative}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
          </div>
          </>
        )}
      </Panel>
    </div>
  );
}
