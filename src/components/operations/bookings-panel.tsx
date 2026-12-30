import { Empty, Panel, StatusPill } from "@/components/ui/primitives";
import { TableScroll } from "@/components/ui/table-scroll";
import type { ReservationRow } from "@/lib/bookings/queries";
import { formatUsd } from "@/lib/money";
import { formatShortDateTime } from "@/lib/time";

export function BookingsPanel({ reservations, total }: { reservations: ReservationRow[]; total: number }) {
  return (
    <Panel title="Bookings" bodyClassName="">
      {reservations.length === 0 ? (
        <Empty title="No bookings yet" body="Quote requests and reservations are listed here as they arrive." />
      ) : (
        <>
          {total > reservations.length ? (
            <p className="border-b border-line px-5 py-2.5 text-sm text-slate">
              Showing {reservations.length} of {total}, soonest pickup first.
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
                  const breakdown = reservation.quoteBreakdown;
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
                        {formatShortDateTime(reservation.pickupDatetime)}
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
  );
}
