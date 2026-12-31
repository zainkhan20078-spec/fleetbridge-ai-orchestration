import { ActionButton } from "@/components/actions/action-button";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import type { DraftContext } from "@/lib/drafts/context";
import { reminderMetadata } from "@/lib/drafts/metadata";
import { formatUsd } from "@/lib/money";

/** Whether a waiting reminder should be replaced instead of approved. */
export const needsReplacing = (artifact: ArtifactRow, context: DraftContext | null): boolean =>
  artifact.reviewStatus === "pending" && context?.invoice?.outdated === true;

/** Why an approved letter should not go out as it stands. */
export function overtaken(artifact: ArtifactRow, context: DraftContext | null): string[] {
  if (artifact.reviewStatus !== "approved") return [];
  const invoice = context?.invoice;
  const stated = reminderMetadata(artifact.metadata)?.balanceDue;
  return [
    context?.tripCancelled
      ? "This trip was cancelled after the letter was approved. If the letter was sent, tell the customer."
      : null,
    invoice?.paid ? "This invoice was paid after the letter was approved. Do not send the letter." : null,
    invoice && !invoice.paid && stated !== undefined && stated !== invoice.balanceDue
      ? `The balance is now ${formatUsd(invoice.balanceDue)}; this letter says ${formatUsd(stated)}. Do not send it as it is.`
      : null,
  ].filter((warning) => warning !== null);
}

/** What has changed since the letter was written. */
export function SinceWritten({ artifact, context }: { artifact: ArtifactRow; context: DraftContext | null }) {
  const written = reminderMetadata(artifact.metadata);
  const invoice = context?.invoice;
  const outdated = needsReplacing(artifact, context);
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
          This letter is out of date. It says {String(written?.daysPastDue)} days and{" "}
          {formatUsd(written?.balanceDue)}; the invoice is now {invoice.daysPastDue} days and{" "}
          {formatUsd(invoice.balanceDue)}.
        </p>
      ) : null}
      {invoice ? (
        <div className="flex flex-wrap items-start gap-2 [&>.btn]:w-full">
          <ActionButton
            action={{ type: "remind", invoiceId: invoice.id, again: true }}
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
