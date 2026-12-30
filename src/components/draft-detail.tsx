import Link from "next/link";
import { Fragment } from "react";
import { ReviewForm } from "@/components/review-form";
import { formatDateTime, formatFullDateTime, StatusPill } from "@/components/ui";
import { formatUsd } from "@/lib/pricing";
import type { ArtifactRow } from "@/lib/queries";

type Metadata = Record<string, unknown>;

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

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

function Decision({ artifact, doneHref }: { artifact: ArtifactRow; doneHref: string }) {
  const data = (artifact.metadata ?? {}) as Metadata;
  const fare =
    fareDifference(data) ??
    (data.guardrail === "match" ? "Fare matches" : data.guardrail === "review" ? "Check the fare" : null);
  const reason = data.guardrail === "review" ? text(data.reviewReason) : null;
  const written = list(data.riskFlags);
  // Claude writes its own flags, so the calculated reason may be missing from them.
  const flags = reason && !written.some((flag) => flag.includes(reason)) ? [reason, ...written] : written;

  if (artifact.reviewStatus !== "pending") {
    const decided = artifact.reviewStatus === "approved" || artifact.reviewStatus === "rejected";
    return (
      <section aria-label="Decision" className="panel p-4" role="status">
        {decided ? (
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
            {artifact.reviewStatus === "approved" ? (
              <p className="mt-2 text-sm text-slate">The email has not been sent. Send it from Gmail.</p>
            ) : null}
          </>
        ) : (
          <p className="text-slate">This draft did not need a decision.</p>
        )}
      </section>
    );
  }

  return (
    <section aria-labelledby="decision-heading" className="panel space-y-3 p-4">
      <h2 id="decision-heading" className="text-lg font-bold">
        Your decision
      </h2>
      {fare || flags.length > 0 ? (
        <div
          className={`rounded-md p-3 text-sm ${data.guardrail === "review" ? "bg-lamp-wash text-lamp-ink" : "bg-page text-ink"}`}
        >
          {fare ? <p className="font-bold">{fare}</p> : null}
          {flags.length > 0 ? (
            <ul className="mt-1 space-y-1">
              {flags.map((flag) => (
                <li key={flag}>{flag}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <ReviewForm artifactId={artifact.id} doneHref={doneHref} />
      <p className="text-sm text-slate">Approving records your decision. It does not send the email. Send it from Gmail.</p>
      {artifact.url ? (
        <a href={artifact.url} target="_blank" rel="noreferrer" className="link text-sm">
          Open in Gmail
        </a>
      ) : (
        <p className="text-sm text-slate">Simulated: this draft is not in a Gmail mailbox.</p>
      )}
    </section>
  );
}

export function DraftDetail({ artifact, doneHref }: { artifact: ArtifactRow; doneHref: string }) {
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
          <Decision artifact={artifact} doneHref={doneHref} />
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
