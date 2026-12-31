import type { ArtifactRow } from "@/lib/drafts/artifacts";
import { draftChecks } from "@/lib/drafts/checks";
import { type BookingLetterMetadata, letterMetadata } from "@/lib/drafts/metadata";
import { formatUsd } from "@/lib/money";

/** Both amounts, when the letter states one and it is not the one dispatch quoted. */
function fareDifference(letter: BookingLetterMetadata | undefined): string | null {
  const { dispatchFare, total, quotable } = letter ?? {};
  if (quotable === false || typeof dispatchFare !== "number" || total === undefined) return null;
  if (dispatchFare.toFixed(2) === total.toFixed(2)) return null;
  return `Dispatch quoted ${formatUsd(dispatchFare)}. This letter says ${formatUsd(total)}.`;
}

export function Checks({ artifact }: { artifact: ArtifactRow }) {
  const letter = letterMetadata(artifact.metadata);
  const { heading, problems, notes, claudeNotes } = draftChecks(artifact.metadata);
  // The reason already gives both amounts, except on drafts written before reasons were listed.
  const said = letter?.reviewReasons !== undefined && problems.some((problem) => problem.startsWith("Dispatch quoted"));
  const difference = said ? null : fareDifference(letter);
  const fare = difference ?? (letter?.guardrail === "match" ? "Fare matches" : null);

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
