import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/actions/action-button";
import { EventStatus } from "@/components/events/events-table";
import { eventLabel, eventOutcome, eventSubject, SIGNATURES } from "@/components/labels";
import { PageHeader, Panel, StatusPill } from "@/components/ui/primitives";
import { RunsTable } from "@/components/workflows/runs-table";
import { getEvent } from "@/lib/events/queries";
import { ROUTING } from "@/lib/events/types";
import { formatFullDateTime } from "@/lib/time";
import { isUuid } from "@/lib/uuid";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Event" };

function Json({ value, label }: { value: unknown; label: string }) {
  return (
    <pre className="code-block max-h-[440px]" tabIndex={0} aria-label={label}>
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

export default async function EventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { event, runs, artifacts, related } = await getEvent(id);
  if (!event) notFound();
  // Validation failed, so no workflow ran and a replay would fail the same way.
  const invalid = event.routing === ROUTING.invalid;

  return (
    <div className="space-y-6">
      <PageHeader
        title={eventLabel(event.eventType)}
        description={`${eventSubject(event) === "Not read" ? "Received" : `${eventSubject(event)}, received`} ${formatFullDateTime(event.receivedAt)}.`}
        actions={
          <>
            <Link href="/events" className={`btn ${invalid ? "btn-primary" : "btn-secondary"}`}>
              Back to events
            </Link>
            {invalid ? null : (
              <ActionButton
                action={{ type: "replay", eventId: event.id, eventType: event.eventType }}
                label="Replay event"
                busyLabel="Replaying"
                variant="primary"
              />
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <EventStatus event={event} />
        <span>{eventOutcome(event)}</span>
        <span className="text-slate">{SIGNATURES[event.signatureStatus] ?? event.signatureStatus}</span>
        <span className="break-all font-mono text-[13px] text-slate">{event.eventId}</span>
      </div>
      {invalid ? (
        <div className="max-w-[68ch] rounded-md bg-bad-wash p-3 font-semibold text-bad">
          <ul className="space-y-1 break-words">
            {(event.error ?? "The payload did not pass validation.").split("; ").map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
          <p className="mt-2 text-ink">
            Correct it in dispatch and send a new event. Replaying this one would fail the same way.
          </p>
        </div>
      ) : event.error ? (
        <p className="max-w-[68ch] break-words rounded-md bg-bad-wash p-3 font-semibold text-bad">{event.error}</p>
      ) : null}

      {invalid ? (
        <Panel title="Payload as received">
          <Json value={event.payload} label="Payload as received" />
        </Panel>
      ) : (
        <>
          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="Payload as received">
              <Json value={event.payload} label="Payload as received" />
            </Panel>
            <Panel title="Normalized data">
              {event.normalized ? (
                <Json value={event.normalized} label="Normalized data" />
              ) : (
                <p className="text-slate">Nothing was stored.</p>
              )}
            </Panel>
          </div>

          <Panel title="Workflow runs" bodyClassName="">
            {runs.length === 0 ? (
              <p className="p-5 text-slate">No workflow ran for this event.</p>
            ) : (
              <RunsTable runs={runs} label="Workflow runs" showWorkflow />
            )}
          </Panel>

          <Panel title="Results">
            {artifacts.length === 0 && related ? (
              <p className="flex flex-wrap items-baseline gap-x-3">
                <span className="min-w-0 break-words">
                  {related.kind === "booking" ? "Booking" : "Invoice"} for {related.name}.
                </span>
                {related.artifactId ? (
                  <Link href={`/outbox?artifact=${related.artifactId}`} className="link">
                    Open letter
                  </Link>
                ) : (
                  <span className="text-slate">No letter was drafted for it.</span>
                )}
              </p>
            ) : artifacts.length === 0 ? (
              <p className="text-slate">This event produced no draft or message.</p>
            ) : (
              <ul className="space-y-2">
                {artifacts.map((artifact) => (
                  <li key={artifact.id} className="flex flex-wrap items-center gap-3">
                    <Link href={`/outbox?artifact=${artifact.id}`} className="link min-w-0 break-words">
                      {artifact.title}
                    </Link>
                    {artifact.mode === "simulated" ? <StatusPill status="simulated" /> : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
