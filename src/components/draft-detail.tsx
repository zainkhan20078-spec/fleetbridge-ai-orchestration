import Link from "next/link";
import { Fragment } from "react";
import { ActionButton } from "@/components/action-button";
import { draftChecks } from "@/components/name-board";
import { ReviewForm } from "@/components/review-form";
import { formatDateTime, formatFullDateTime, StatusPill } from "@/components/ui";
import { formatUsd } from "@/lib/pricing";
import type { ArtifactRow, getDraftContext } from "@/lib/queries";

type Metadata = Record<string, unknown>;

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

type DraftContext = Awaited<ReturnType<typeof getDraftContext>> | null;

/** Lets a long address wrap after "@" or a dot instead of in the middle of a word. */
function Address({ value }: { value: string }) {
  return value.split(/(?<=[@.])/).map((part, index) => (
    <Fragment key={index}>
      {part}
      <wbr />
    </Fragment>
  ));
}

const PHONE = /(\(\d{3}\) \d{3}-\d{4}|\+1 \d{3} \d{3} \d{4})/;

/** The split keeps each phone number at an odd index, where it is held on one line. */
function LetterBody({ body }: { body: string }) {
  return body.split(PHONE).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** Both amounts, when the letter states one and it is not the one dispatch quoted. */
function fareDifference(data: Metadata): string | null {
  const { dispatchFare, total, quotable } = data;
  if (quotable === false || typeof dispatchFare !== "number" || typeof total !== "number") return null;
  if (dispatchFare.toFixed(2) === total.toFixed(2)) return null;
  return `Dispatch quoted ${formatUsd(dispatchFare)}. This letter says ${formatUsd(total)}.`;
}

function parseRow(body: string): Array<[string, string]> | null {
  try {
    const value = JSON.parse(body) as Record<string, unknown>;
    return Object.entries(value).map(([key, cell]) => {
      const isTimestamp = typeof cell === "string" && /^\d{4}-\d\d-\d\dT/.test(cell);
      return [key.replaceAll("_", " "), isTimestamp ? formatFullDateTime(cell) : String(cell)];
    });
  } catch {
    return null;
  }
}

function HowMade({ artifact }: { artifact: ArtifactRow }) {
  const data = (artifact.metadata ?? {}) as Metadata;
  const actions = list(data.recommendedActions);
  const facts: Array<[string, string | null, boolean?]> = [
    ["Delivery", artifact.mode === "simulated" ? "Simulated" : "Delivered"],
    ["Model", text(data.model), true],
    ["Reference", artifact.reference, true],
    ["Draft id", artifact.id, true],
    ["Run id", artifact.runId, true],
    ["Note from the writer", text(data.internalNote)],
    ["Suggested next steps", actions.length > 0 ? actions.join(". ") : null],
  ];

  return (
    <details className="panel px-4 py-3">
      <summary className="cursor-pointer font-bold">How this was made</summary>
      <dl className="mt-3 space-y-2 text-sm">
        {facts.map(([label, value, mono]) =>
          value ? (
            <div key={label}>
              <dt className="text-slate">{label}</dt>
              <dd className={`break-all ${mono ? "font-mono text-[13px]" : ""}`}>{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {artifact.runId ? (
        <Link href={`/workflows/${artifact.runId}`} className="link mt-3 inline-block text-sm">
          See the run
        </Link>
      ) : null}
    </details>
  );
}

/** Whether a waiting reminder should be replaced instead of approved. */
const isOutdated = (artifact: ArtifactRow, context: DraftContext): boolean =>
  artifact.reviewStatus === "pending" && context?.invoice?.outdated === true;

/** Why an approved letter should not go out as it stands. */
function overtaken(artifact: ArtifactRow, context: DraftContext): string[] {
  if (artifact.reviewStatus !== "approved") return [];
  const invoice = context?.invoice;
  const stated = (artifact.metadata as Metadata | null)?.balanceDue;
  return [
    context?.tripCancelled
      ? "This trip was cancelled after the letter was approved. If the letter was sent, tell the customer."
      : null,
    invoice?.paid ? "This invoice was paid after the letter was approved. Do not send the letter." : null,
    invoice && !invoice.paid && typeof stated === "number" && stated !== invoice.balanceDue
      ? `The balance is now ${formatUsd(invoice.balanceDue)}; this letter says ${formatUsd(stated)}. Do not send it as it is.`
      : null,
  ].filter((warning) => warning !== null);
}

/** What has changed since the letter was written. */
function SinceWritten({ artifact, context }: { artifact: ArtifactRow; context: DraftContext }) {
  const data = (artifact.metadata ?? {}) as Metadata;
  const invoice = context?.invoice;
  const outdated = isOutdated(artifact, context);
  const rejected = artifact.reviewStatus === "rejected" && artifact.reviewedBy !== "system";

  return (
    <div className="since-written space-y-3">
      {overtaken(artifact, context).map((warning) => (
        <p key={warning} className="rounded-md bg-lamp-wash p-3 text-sm font-semibold text-lamp-ink">
          {warning}
        </p>
      ))}
      {invoice && outdated ? (
        <p className="rounded-md bg-lamp-wash p-3 text-sm font-semibold text-lamp-ink">
          This letter is out of date. It says {String(data.daysPastDue)} days and{" "}
          {formatUsd(data.balanceDue as number | null)}; the invoice is now {invoice.daysPastDue} days and{" "}
          {formatUsd(invoice.balanceDue)}.
        </p>
      ) : null}
      {invoice ? (
        <div className="flex flex-wrap items-start gap-2 [&>.btn]:w-full">
          <ActionButton
            action={{ type: "escalate", invoiceId: invoice.id, again: true }}
            label="Draft new reminder"
            busyLabel="Drafting"
            variant={outdated ? "primary" : "secondary"}
            available={(outdated && invoice.balanceDue > 0) || (rejected && invoice.canRedraft)}
          />
        </div>
      ) : null}
    </div>
  );
}

function Checks({ artifact }: { artifact: ArtifactRow }) {
  const data = (artifact.metadata ?? {}) as Metadata;
  const { heading, problems, notes, claudeNotes } = draftChecks(data);
  // The reason already gives both amounts, except on drafts written before reasons were listed.
  const said = Array.isArray(data.reviewReasons) && problems.some((problem) => problem.startsWith("Dispatch quoted"));
  const difference = said ? null : fareDifference(data);
  const fare = difference ?? (data.guardrail === "match" ? "Fare matches" : null);

  return (
    <>
      {heading ? (
        <div role="group" aria-labelledby="check-heading" className="rounded-md bg-lamp-wash p-3 text-sm text-lamp-ink">
          <h3 id="check-heading" className="text-[15px] font-bold">
            {heading}
          </h3>
          {difference ? <p className="mt-2 font-semibold">{difference}</p> : null}
          {problems.length > 0 ? (
            <ul className="mt-2 list-disc space-y-2.5 pl-5">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : fare ? (
        <p className="rounded-md bg-page p-3 text-sm font-bold">{fare}</p>
      ) : null}
      {claudeNotes.length > 0 ? (
        <div className="text-sm">
          <h3 className="font-bold">Claude also noted</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {claudeNotes.map((remark) => (
              <li key={remark}>{remark}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {notes.map((note) => (
        <p key={note} className="text-sm">
          {note}
        </p>
      ))}
    </>
  );
}

/**
 * One panel whatever the decision, so the result of drafting a new reminder stays on screen after the old
 * letter is closed.
 */
function Decision({ artifact, context, doneHref }: { artifact: ArtifactRow; context: DraftContext; doneHref: string }) {
  const pending = artifact.reviewStatus === "pending";
  const decided = artifact.reviewStatus === "approved" || artifact.reviewStatus === "rejected";
  const replaceable = isOutdated(artifact, context) && (context?.invoice?.balanceDue ?? 0) > 0;

  return (
    <section
      aria-label={pending ? undefined : "Decision"}
      aria-labelledby={pending ? "decision-heading" : undefined}
      role={pending ? undefined : "status"}
      className="panel flex flex-col gap-3 p-4"
    >
      <div>
        {pending ? (
          <h2 id="decision-heading" className="text-lg font-bold">
            Your decision
          </h2>
        ) : decided ? (
          <>
            <h2 className="text-lg font-bold">
              {artifact.reviewedBy === "system"
                ? "Closed automatically"
                : artifact.reviewStatus === "approved"
                  ? "Approved"
                  : "Rejected"}
            </h2>
            <p className="mt-1 text-sm text-slate">{formatDateTime(artifact.reviewedAt)}</p>
            {artifact.reviewNote ? <p className="mt-2 whitespace-pre-wrap break-words">{artifact.reviewNote}</p> : null}
            {artifact.reviewStatus === "approved" && overtaken(artifact, context).length === 0 ? (
              <p className="mt-2 text-sm text-slate">The email has not been sent. Send it from Gmail.</p>
            ) : null}
          </>
        ) : (
          <p className="text-slate">This draft did not need a decision.</p>
        )}
      </div>
      <SinceWritten artifact={artifact} context={context} />
      {pending ? <Checks artifact={artifact} /> : null}
      <ReviewForm artifactId={artifact.id} doneHref={doneHref} secondary={replaceable} pending={pending} />
      {pending ? (
        <>
          <p className="text-sm text-slate">
            Approving records your decision. It does not send the email. Send it from Gmail.
          </p>
          {artifact.url ? (
            <a href={artifact.url} target="_blank" rel="noreferrer" className="link text-sm">
              Open Gmail drafts
            </a>
          ) : (
            <p className="text-sm text-slate">Simulated: this draft is not in a Gmail mailbox.</p>
          )}
        </>
      ) : null}
    </section>
  );
}

export function DraftDetail({
  artifact,
  context,
  doneHref,
}: {
  artifact: ArtifactRow;
  context: DraftContext;
  doneHref: string;
}) {
  if (artifact.kind === "gmail_draft") {
    const data = (artifact.metadata ?? {}) as Metadata;
    // One letter split in two, so the decision can sit between heading and body on a phone.
    return (
      <article className="flex flex-col xl:grid xl:grid-cols-[minmax(0,1fr)_280px] xl:grid-rows-[auto_1fr] xl:gap-x-4">
        <div className="panel px-5 pt-6 sm:px-10 sm:pt-9 lg:order-2 lg:rounded-b-none lg:border-b-0 xl:col-start-1 xl:row-start-1 max-lg:pb-5">
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 lg:border-b lg:border-line lg:pb-5">
            <dt className="text-slate">To</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">
              <Address value={text(data.recipient) ?? "No recipient"} />
            </dd>
            <dt className="text-slate">Subject</dt>
            <dd className="break-words font-bold">{artifact.title}</dd>
          </dl>
        </div>
        <div className="space-y-4 max-lg:my-3 lg:order-1 lg:mb-4 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:mb-0">
          <Decision artifact={artifact} context={context} doneHref={doneHref} />
          <div className="max-lg:hidden">
            <HowMade artifact={artifact} />
          </div>
        </div>
        <div className="panel self-start px-5 py-6 sm:px-10 sm:pb-10 lg:order-3 lg:w-full lg:rounded-t-none lg:border-t-0 lg:pt-6 xl:col-start-1 xl:row-start-2">
          <p className="max-w-[65ch] whitespace-pre-wrap break-words text-base leading-[1.65]">
            <LetterBody body={artifact.body} />
          </p>
        </div>
        <div className="mt-3 lg:hidden">
          <HowMade artifact={artifact} />
        </div>
      </article>
    );
  }

  const cells = artifact.kind === "sheets_row" ? parseRow(artifact.body) : null;

  return (
    <article className="space-y-4">
      <div className="panel p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="min-w-0 break-words text-lg font-bold">
            {artifact.kind === "slack_message" ? artifact.target : artifact.title}
          </h2>
          {artifact.mode === "simulated" ? <StatusPill status="simulated" /> : null}
        </div>
        {cells ? (
          <dl className="mt-4 divide-y divide-line border-y border-line text-sm">
            {cells.map(([key, value]) => (
              <div key={key} className="grid gap-x-4 py-2 sm:grid-cols-[200px_minmax(0,1fr)]">
                <dt className="text-slate first-letter:uppercase">{key}</dt>
                <dd className="break-words">{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-3 max-w-[68ch] whitespace-pre-wrap break-words">{artifact.body}</p>
        )}
      </div>
      <HowMade artifact={artifact} />
    </article>
  );
}
