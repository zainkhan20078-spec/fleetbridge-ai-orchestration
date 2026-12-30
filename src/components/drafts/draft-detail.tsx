import { Decision } from "@/components/drafts/decision";
import { HowMade } from "@/components/drafts/how-made";
import { Address, LetterBody } from "@/components/drafts/letter-text";
import { StatusPill } from "@/components/ui/primitives";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import type { DraftContext } from "@/lib/drafts/context";
import { parseMetadata } from "@/lib/drafts/metadata";
import { formatFullDateTime } from "@/lib/time";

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

export function DraftDetail({
  artifact,
  context,
  doneHref,
}: {
  artifact: ArtifactRow;
  context: DraftContext | null;
  doneHref: string;
}) {
  if (artifact.kind === "gmail_draft") {
    const data = parseMetadata(artifact.metadata);
    const recipient = "recipient" in data ? data.recipient : undefined;
    // One letter split in two, so the decision can sit between heading and body on a phone.
    return (
      <article className="flex flex-col xl:grid xl:grid-cols-[minmax(0,1fr)_280px] xl:grid-rows-[auto_1fr] xl:gap-x-4">
        <div className="panel px-5 pt-6 sm:px-10 sm:pt-9 lg:order-2 lg:rounded-b-none lg:border-b-0 xl:col-start-1 xl:row-start-1 max-lg:pb-5">
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 lg:border-b lg:border-line lg:pb-5">
            <dt className="text-slate">To</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">
              <Address value={recipient || "No recipient"} />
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
