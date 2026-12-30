import Link from "next/link";
import type { ArtifactRow } from "@/lib/drafts/artifacts";
import { parseMetadata } from "@/lib/drafts/metadata";

export function HowMade({ artifact }: { artifact: ArtifactRow }) {
  const data = parseMetadata(artifact.metadata);
  const actions = ("recommendedActions" in data ? data.recommendedActions : undefined) ?? [];
  const internalNote = "internalNote" in data ? data.internalNote : undefined;
  const facts: Array<[string, string | null, boolean?]> = [
    ["Delivery", artifact.mode === "simulated" ? "Simulated" : "Delivered"],
    ["Model", data.model ?? null, true],
    ["Reference", artifact.reference, true],
    ["Draft id", artifact.id, true],
    ["Run id", artifact.runId, true],
    ["Note from the writer", internalNote ?? null],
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
