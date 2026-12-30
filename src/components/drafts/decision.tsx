import { needsReplacing, overtaken, SinceWritten } from "@/components/drafts/draft-changes";
import { Checks } from "@/components/drafts/draft-checks";
import { ReviewForm } from "@/components/drafts/review-form";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import type { DraftContext } from "@/lib/drafts/context";
import { formatShortDateTime } from "@/lib/time";

/**
 * One panel whatever the decision, so the result of drafting a new reminder stays on screen after the old
 * letter is closed.
 */
export function Decision({ artifact, context, doneHref }: { artifact: ArtifactRow; context: DraftContext | null; doneHref: string }) {
  const pending = artifact.reviewStatus === "pending";
  const decided = artifact.reviewStatus === "approved" || artifact.reviewStatus === "rejected";
  const replaceable = needsReplacing(artifact, context) && (context?.invoice?.balanceDue ?? 0) > 0;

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
            <p className="mt-1 text-sm text-slate">{formatShortDateTime(artifact.reviewedAt)}</p>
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
