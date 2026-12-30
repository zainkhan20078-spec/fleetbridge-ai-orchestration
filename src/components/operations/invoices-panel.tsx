import { ActionButton } from "@/components/actions/action-button";
import { Empty, Panel, StatusPill } from "@/components/ui/primitives";
import { TableScroll } from "@/components/ui/table-scroll";
import { WORKFLOW_CONFIG } from "@/lib/config";
import type { InvoiceRow } from "@/lib/invoices/queries";
import { formatUsd } from "@/lib/money";

export function InvoicesPanel({ invoices }: { invoices: InvoiceRow[] }) {
  const threshold = WORKFLOW_CONFIG.reminderAfterDays;

  return (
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
                              action={{ type: "remind", invoiceId: invoice.id, again }}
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
  );
}
