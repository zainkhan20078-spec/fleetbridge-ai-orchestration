import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/actions/action-button";
import { NameBoard } from "@/components/drafts/name-board";
import { EventSimulator } from "@/components/events/event-simulator";
import { EventsTable } from "@/components/events/events-table";
import { FOLLOW_UPS } from "@/components/labels";
import { ConnectionAlert } from "@/components/shell/connection-alert";
import { Empty, FigureStrip, PageHeader, Panel, StatusPill } from "@/components/ui/primitives";
import { TableScroll } from "@/components/ui/table-scroll";
import { SECURITY_CONFIG } from "@/lib/config";
import { DEMO_SCENARIOS } from "@/lib/demo/scenarios";
import { getFollowUps } from "@/lib/drafts/context";
import { listArtifacts } from "@/lib/drafts/queries";
import { listEvents } from "@/lib/events/queries";
import { listInvoices } from "@/lib/invoices/queries";
import { getDashboardMetrics } from "@/lib/metrics";
import { formatUsd } from "@/lib/money";
import { getConnectionProblems } from "@/lib/workflows/connections";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Overview" };

function FollowUps({ items, id }: { items: Awaited<ReturnType<typeof getFollowUps>>; id: string }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id} className="rounded-md bg-lamp-wash p-5 text-lamp-ink">
      <h2 id={id} className="text-lg font-bold">
        Already approved, now out of date
      </h2>
      <ul className="mt-2 divide-y divide-lamp/40">
        {items.map((item) => (
          <li key={item.artifactId} className="flex flex-wrap items-center gap-x-4">
            <span className="min-w-0 break-words font-bold">{item.name}</span>
            <span>{FOLLOW_UPS[item.reason]}</span>
            <Link
              href={`/outbox?artifact=${item.artifactId}`}
              aria-label={`Open letter for ${item.name}`}
              className="link ml-auto inline-flex min-h-11 items-center"
            >
              Open letter
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function OverviewPage() {
  const [metrics, events, oldest, invoices, followUps, problems] = await Promise.all([
    getDashboardMetrics(),
    listEvents({ limit: 8 }),
    listArtifacts({ reviewStatus: "pending", order: "oldest", limit: 3 }),
    listInvoices(),
    getFollowUps(),
    getConnectionProblems(),
  ]);

  const overdue = invoices
    .filter((invoice) => invoice.daysPastDue > 0 && Number(invoice.balanceDue) > 0 && invoice.status !== "resolved")
    .slice(0, 5);
  const waiting = metrics.pendingReview;
  const needsAttention = problems.length > 0 || followUps.length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Drafts waiting for a decision, and what has happened in the last 24 hours."
        actions={
          <>
            <ActionButton action={{ type: "check-overdue" }} label="Check overdue invoices" busyLabel="Checking invoices" />
            <ActionButton action={{ type: "audit" }} label="Run daily audit" busyLabel="Running audit" variant="primary" />
          </>
        }
      />

      {/* Printed twice so that reading order matches what is seen; only one copy is ever displayed. */}
      {needsAttention ? (
        <div className="space-y-6 sm:hidden">
          <ConnectionAlert problems={problems} id="connection-heading-small" />
          <FollowUps items={followUps} id="follow-heading-small" />
        </div>
      ) : null}

      <section aria-labelledby="board-heading" className="rounded-md bg-coach p-6 text-white sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="board-heading" className="text-2xl font-extrabold">
            {waiting === 0
              ? "Nothing is waiting for you"
              : `${waiting} ${waiting === 1 ? "draft needs" : "drafts need"} your decision`}
          </h2>
          {waiting > 0 ? (
            <Link href="/outbox?tab=waiting" className="font-bold text-white underline underline-offset-[3px]">
              See all drafts
            </Link>
          ) : null}
        </div>
        {waiting === 0 ? (
          <p className="mt-2 max-w-[68ch] text-coach-mist">New drafts appear here as bookings and invoices arrive.</p>
        ) : (
          <ul className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {oldest.map((draft) => (
              <li key={draft.id} className="grid">
                <NameBoard draft={draft} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {needsAttention ? (
        <div className="space-y-6 max-sm:hidden">
          <ConnectionAlert problems={problems} id="connection-heading" />
          <FollowUps items={followUps} id="follow-heading" />
        </div>
      ) : null}

      <FigureStrip
        items={[
          { label: "Events", value: metrics.events24h, hint: "Last 24 hours" },
          { label: "Failed events", value: metrics.eventsFailed, hint: "Last 24 hours" },
          { label: "Escalated invoices", value: metrics.escalatedInvoices, hint: "Right now" },
          { label: "Outstanding balance", value: formatUsd(metrics.outstandingBalance), hint: "Unresolved invoices" },
          {
            label: "Revenue from completed shifts",
            value: formatUsd(metrics.totalRevenue),
            hint: "All shifts on record",
          },
        ]}
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel
          title="Latest events"
          action={
            <Link href="/events" className="link">
              All events
            </Link>
          }
          bodyClassName=""
        >
          {events.length === 0 ? (
            <Empty title="No events yet" body="Bookings, invoices and shifts are listed here as they arrive." />
          ) : (
            <EventsTable events={events} label="Latest events" />
          )}
        </Panel>

        <div className="min-w-0 space-y-6">
          {SECURITY_CONFIG.simulatorEnabled ? (
            <Panel title="Try a sample event">
              <EventSimulator
                scenarios={DEMO_SCENARIOS.map(({ key, label, eventType }) => ({
                  key,
                  label,
                  eventType,
                }))}
              />
            </Panel>
          ) : null}
          <Panel title="Overdue invoices" bodyClassName="">
            {overdue.length === 0 ? (
              <Empty title="Nothing overdue" body="Invoices past their due date are listed here." />
            ) : (
              <TableScroll label="Overdue invoices">
                <table className="data-table data-table-compact">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th className="num">Balance</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overdue.map((invoice) => (
                      <tr key={invoice.id}>
                        <td>
                          <span className="font-semibold">{invoice.corporateName}</span>
                          <span className="block whitespace-nowrap text-[13px] text-slate">{invoice.daysPastDue} days overdue</span>
                        </td>
                        <td className="num whitespace-nowrap">{formatUsd(invoice.balanceDue)}</td>
                        <td>
                          <StatusPill status={invoice.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
