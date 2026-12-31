import type { Metadata } from "next";
import { ActionButton } from "@/components/actions/action-button";
import { BookingsPanel } from "@/components/operations/bookings-panel";
import { InvoicesPanel } from "@/components/operations/invoices-panel";
import { MessagesPanel } from "@/components/operations/messages-panel";
import { ShiftsPanel } from "@/components/operations/shifts-panel";
import { PageHeader } from "@/components/ui/primitives";
import { listCommunications, listShifts } from "@/lib/audit/queries";
import { countReservations, listReservations } from "@/lib/bookings/queries";
import { listInvoices } from "@/lib/invoices/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Operations" };

export default async function OperationsPage() {
  const [reservations, bookings, invoices, shifts, messages] = await Promise.all([
    listReservations(100),
    countReservations(),
    listInvoices(),
    listShifts(10),
    listCommunications(12),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operations"
        description="Bookings, invoices, shifts and customer messages as the console holds them."
        actions={<ActionButton action={{ type: "check-overdue" }} label="Check overdue invoices" busyLabel="Checking invoices" />}
      />

      <BookingsPanel reservations={reservations} total={bookings} />

      <InvoicesPanel invoices={invoices} />

      <ShiftsPanel shifts={shifts} />

      <MessagesPanel messages={messages} />
    </div>
  );
}
