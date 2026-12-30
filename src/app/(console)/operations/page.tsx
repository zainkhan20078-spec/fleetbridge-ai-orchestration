import type { Metadata } from "next";
import { ActionButton } from "@/components/action-button";
import { TableScroll } from "@/components/table-scroll";
import { Empty, formatDateTime, PageHeader, Panel, StatusPill } from "@/components/ui";
import { WORKFLOW_CONFIG } from "@/lib/config";
import { formatUsd } from "@/lib/pricing";
import { countReservations, listCommunications, listInvoices, listReservations, listShifts } from "@/lib/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Operations" };

const minutes = (seconds: number): string => `${Math.round(seconds / 60)} min`;

export default async function OperationsPage() {
  const [reservations, bookings, invoices, shifts, messages] = await Promise.all([
    listReservations(100),
    countReservations(),
    listInvoices(),
    listShifts(10),
    listCommunications(12),
  ]);
  const threshold = WORKFLOW_CONFIG.arEscalationDays;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations"
        description="Bookings, invoices, shifts and customer messages as the console holds them."
        actions={<ActionButton action={{ type: "sweep" }} label="Check overdue invoices" busyLabel="Checking invoices" />}
      />

      <Panel title="Bookings" bodyClassName="">
        {reservations.length === 0 ? (
          <Empty title="No bookings yet" body="Quote requests and reservations are listed here as they arrive." />
        ) : (
          <>
            {bookings > reservations.length ? (
              <p className="border-b border-line px-5 py-2.5 text-sm text-slate">
                Showing {reservations.length} of {bookings}, soonest pickup first.
              </p>
            ) : null}
            <TableScroll label="Bookings">
              <table className="data-table stack-table" role="table">
                <thead>
                  <tr role="row">
                    <th role="columnheader">Passenger</th>
                    <th role="columnheader">Pickup</th>
                    <th role="columnheader">Vehicle</th>
                    <th role="columnheader" className="num">Dispatch fare</th>
                    <th role="columnheader">Fare check</th>
                    <th role="columnheader">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {reservations.map((reservation) => {
                    const breakdown = reservation.quoteBreakdown as Record<string, unknown>;
                    const matches = breakdown.guardrail === "match";

                    return (
                      <tr key={reservation.id} role="row">
                        <td role="cell" className="wide sm:min-w-[180px]">
                          <span className="font-semibold">{reservation.passengerName}</span>
                          <span className="block text-[13px] text-slate">
                            {reservation.corporateName ?? "Private client"}
                          </span>
                        </td>
                        <td role="cell" data-label="Pickup" className="wide sm:min-w-[240px]">
                          {formatDateTime(reservation.pickupDatetime)}
                          <span className="block max-w-[44ch] text-[13px] text-slate">
                            {reservation.pickupLocation} to {reservation.dropoffLocation}
                          </span>
                        </td>
                        <td role="cell" data-label="Vehicle">{reservation.vehicleTypeRequested}</td>
                        <td role="cell" data-label="Dispatch fare" className="num whitespace-nowrap">
                          {reservation.dispatchFare === null ? (
                            <span className="text-slate">None sent</span>
                          ) : (
                            formatUsd(reservation.dispatchFare)
                          )}
                        </td>
                        <td role="cell" data-label="Fare check">
                          {reservation.status === "cancelled" ? (
                            <span className="text-slate">Not needed</span>
                          ) : (
                            <StatusPill status={matches ? "verified" : "review"} label={matches ? "Fare matches" : "Check the fare"} />
                          )}
                        </td>
                        <td role="cell" data-label="Status">
                          {reservation.cancelledEarlier && reservation.status !== "cancelled" ? (
                            <StatusPill status="review" label="cancelled earlier" />
                          ) : (
                            <StatusPill
                              status={reservation.status}
                              label={reservation.status === "quote_drafted" ? "Draft written" : undefined}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          </>
        )}
      </Panel>

      <Panel title="Invoices" bodyClassName="">
        {invoices.length === 0 ? (
          <Empty title="No invoices yet" body="Past due invoices are listed here as they arrive." />
        ) : (
          <TableScroll label="Invoices">
            <table className="data-table stack-table" role="table">
              <thead>
                <tr role="row">
                  <th role="columnheader">Account</th>
                  <th role="columnheader">Invoice</th>
                  <th role="columnheader" className="num">Balance</th>
                  <th role="columnheader" className="num">Days overdue</th>
                  <th role="columnheader">Status</th>
                  <th role="columnheader">Actions</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => {
                  const paid = invoice.status === "resolved";
                  const owed = Number(invoice.balanceDue) > 0;
                  const due = owed && invoice.status === "tracked" && invoice.daysPastDue > threshold;
                  const again = owed && invoice.canRedraft;
                  return (
                    <tr key={invoice.id} role="row">
                      <td role="cell" className="wide sm:min-w-[200px]">
                        <span className="font-semibold">{invoice.corporateName}</span>
                        <span className="block break-all text-[13px] text-slate">{invoice.billingContactEmail}</span>
                      </td>
                      <td role="cell" data-label="Invoice" className="whitespace-nowrap font-mono text-[13px]">
                        {invoice.invoiceNumber}
                      </td>
                      <td role="cell" data-label="Balance" className="num whitespace-nowrap">
                        {formatUsd(invoice.balanceDue)}
                      </td>
                      <td role="cell" data-label="Days overdue" className="num">
                        {paid ? (
                          <>
                            <span aria-hidden="true" className="text-slate">
                              —
                            </span>
                            <span className="sr-only">None, paid</span>
                          </>
                        ) : (
                          invoice.daysPastDue
                        )}
                      </td>
                      <td role="cell" data-label="Status">
                        {paid ? (
                          <StatusPill status="ok" label="paid" />
                        ) : (
                          <StatusPill status={owed ? invoice.status : "nothing due"} />
                        )}
                      </td>
                      <td role="cell" className="wide sm:min-w-[320px]">
                        {paid ? null : (
                          <div className="row-actions flex flex-wrap items-start gap-2">
                            {due || again ? (
                              <ActionButton
                                action={{ type: "escalate", invoiceId: invoice.id, again }}
                                label={again ? "Draft new reminder" : "Draft reminder"}
                                accessibleLabel={`Draft ${again ? "new " : ""}reminder for ${invoice.corporateName}`}
                                busyLabel="Drafting"
                              />
                            ) : null}
                            <ActionButton
                              action={{ type: "paid", invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber }}
                              label="Mark as paid"
                              accessibleLabel={`Mark invoice ${invoice.invoiceNumber} as paid`}
                              busyLabel="Saving"
                            />
                            {due || again || !owed ? null : (
                              <span className="self-center text-slate">
                                {invoice.status === "escalated" ? "Reminder drafted" : `Reminder after ${threshold} days`}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      <Panel title="Shifts" bodyClassName="">
        {shifts.length === 0 ? (
          <Empty title="No shifts yet" body="Completed shifts are listed here as drivers finish them." />
        ) : (
          <TableScroll label="Shifts">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Driver</th>
                  <th>Completed</th>
                  <th className="num">Trips</th>
                  <th className="num">Revenue</th>
                  <th>Incidents</th>
                </tr>
              </thead>
              <tbody>
                {shifts.map((shift) => (
                  <tr key={shift.id}>
                    <td className="whitespace-nowrap">
                      <span className="font-semibold">{shift.driverName ?? shift.driverId}</span>
                      <span className="block font-mono text-[13px] text-slate">{shift.driverId}</span>
                    </td>
                    <td className="whitespace-nowrap">{formatDateTime(shift.completedAt)}</td>
                    <td className="num">{shift.tripsCompleted}</td>
                    <td className="num whitespace-nowrap">{formatUsd(shift.totalRevenue)}</td>
                    <td className="min-w-[220px]">
                      {shift.incidentFlags.length === 0 ? (
                        <span className="text-slate">None</span>
                      ) : (
                        <ul className="font-semibold text-lamp-ink">
                          {shift.incidentFlags.map((flag) => (
                            <li key={flag}>{flag}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>

      <Panel title="Messages" bodyClassName="">
        {messages.length === 0 ? (
          <Empty title="No messages yet" body="Customer emails and call transcripts are listed here." />
        ) : (
          <TableScroll label="Messages">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Received</th>
                  <th>From</th>
                  <th>By</th>
                  <th>Message</th>
                  <th className="num">Reply time</th>
                </tr>
              </thead>
              <tbody>
                {messages.map((message) => (
                  <tr key={message.id}>
                    <td className="whitespace-nowrap">{formatDateTime(message.receivedAt)}</td>
                    <td className="min-w-[140px] font-semibold">{message.customerName}</td>
                    <td>{message.channel === "phone" ? "Phone" : "Email"}</td>
                    <td className="min-w-[280px]">
                      <span className="line-clamp-2 max-w-[68ch]">{message.content}</span>
                    </td>
                    <td className="num whitespace-nowrap">{minutes(message.responseTimeSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>
    </div>
  );
}
