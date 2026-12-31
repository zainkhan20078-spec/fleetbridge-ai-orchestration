import Link from "next/link";
import { eventLabel, eventOutcome, eventSubject } from "@/components/labels";
import { StatusPill } from "@/components/ui/primitives";
import { TableScroll } from "@/components/ui/table-scroll";
import type { EventRow } from "@/lib/events/queries";
import { ROUTING } from "@/lib/events/types";
import { formatShortDateTime } from "@/lib/time";

/** An event that matched nothing was processed, but it is not a success to show in green. */
export function EventStatus({ event }: { event: Pick<EventRow, "status" | "routing"> }) {
  return <StatusPill status={event.routing === ROUTING.noMatch ? ROUTING.noMatch : event.status} label={event.status} />;
}

function Failure({ event }: { event: EventRow }) {
  return event.status === "failed" && event.error ? (
    <span className="block max-w-[44ch] break-words text-[13px] text-bad">{event.error}</span>
  ) : null;
}

export function EventsTable({ events, label }: { events: EventRow[]; label: string }) {
  return (
    <>
      <ul aria-label={label} className="divide-y divide-line sm:hidden">
        {events.map((event) => (
          <li key={event.id} className="px-5 py-3">
            <div className="flex items-center justify-between gap-3">
              <Link href={`/events/${event.id}`} className="link inline-flex min-h-11 min-w-0 items-center">
                {eventLabel(event.eventType)}
              </Link>
              <EventStatus event={event} />
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 break-words">{eventSubject(event)}</span>
              <span className="shrink-0 text-[13px] text-slate">{formatShortDateTime(event.receivedAt)}</span>
            </div>
            {event.routing === ROUTING.noMatch ? <p className="text-[13px] text-slate">{eventOutcome(event)}</p> : null}
            <Failure event={event} />
          </li>
        ))}
      </ul>
      <div className="max-sm:hidden">
        <TableScroll label={label}>
          <table className="data-table data-table-compact">
            <thead>
              <tr>
                <th>Received</th>
                <th>Event</th>
                <th>Who</th>
                <th>Status</th>
                <th>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id}>
                  <td className="whitespace-nowrap">{formatShortDateTime(event.receivedAt)}</td>
                  <td>
                    <Link href={`/events/${event.id}`} className="link whitespace-nowrap">
                      {eventLabel(event.eventType)}
                    </Link>
                    <Failure event={event} />
                  </td>
                  <td className="min-w-[140px]">{eventSubject(event)}</td>
                  <td>
                    <EventStatus event={event} />
                  </td>
                  <td className="min-w-[120px] text-slate xl:whitespace-nowrap">{eventOutcome(event)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>
    </>
  );
}
