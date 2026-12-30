import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { EventsTable } from "@/components/events/events-table";
import { eventLabel } from "@/components/labels";
import { Empty, PageHeader, Panel } from "@/components/ui/primitives";
import { listEvents } from "@/lib/events/queries";
import { CANONICAL_EVENT_TYPES } from "@/lib/events/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Events" };

const STATUSES = [
  ["processed", "Processed"],
  ["failed", "Failed"],
  ["received", "Received"],
] as const;

const first = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value) ?? "";

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = first(params.q);
  const status = first(params.status);
  const type = first(params.type);
  const events = await listEvents({ q, status, eventType: type, limit: 100 });
  const filtered = Boolean(q || status || type);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Events"
        description="Everything received from dispatch, newest first. Open a failed event to see why it failed."
      />

      <Form
        key={`${q}|${status}|${type}`}
        action="/events"
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
        role="search"
      >
        <label className="block min-w-0 flex-1 text-sm font-semibold">
          Search
          <input type="search" name="q" defaultValue={q} className="field mt-1 block font-normal" placeholder="Name, id or error text" />
        </label>
        <label className="block text-sm font-semibold">
          Status
          <select name="status" defaultValue={status} className="field mt-1 block font-normal sm:w-40">
            <option value="">Any status</option>
            {STATUSES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Type
          <select name="type" defaultValue={type} className="field mt-1 block font-normal sm:w-52">
            <option value="">Any type</option>
            {CANONICAL_EVENT_TYPES.map((value) => (
              <option key={value} value={value}>
                {eventLabel(value)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn btn-secondary">
          Apply filters
        </button>
        {filtered ? (
          <Link href="/events" className="link py-2">
            Clear
          </Link>
        ) : null}
      </Form>

      <Panel bodyClassName="">
        {events.length === 0 ? (
          <Empty
            title={filtered ? "No events match" : "No events yet"}
            body={filtered ? "Change the search or clear the filters." : "Events are listed here as they arrive from dispatch."}
          />
        ) : (
          <EventsTable events={events} label="Events" />
        )}
      </Panel>
      {events.length === 100 ? (
        <p className="text-sm text-slate">Showing the newest 100. Search to find older ones.</p>
      ) : null}
    </div>
  );
}
