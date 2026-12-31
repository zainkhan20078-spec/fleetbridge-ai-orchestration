import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { workflowName } from "@/components/labels";
import { PageHeader, Panel, StatusPill } from "@/components/ui/primitives";
import { writer } from "@/components/workflows/runs-table";
import { formatFullDateTime } from "@/lib/time";
import { isUuid } from "@/lib/uuid";
import { getRun } from "@/lib/workflows/queries";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Workflow run" };

export default async function RunDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const { run, artifacts } = await getRun(id);
  if (!run) notFound();

  const facts: Array<[string, string, boolean?]> = [
    ["Started by", { webhook: "An incoming event", cron: "The scheduled job", manual: "Someone in the console" }[run.trigger] ?? run.trigger],
    ["Started", formatFullDateTime(run.startedAt)],
    ["Finished", run.finishedAt ? formatFullDateTime(run.finishedAt) : "Still running"],
    ["Written by", writer(run.mode)],
    ["Model", run.model ?? "None", true],
    ["Time taken", `${run.latencyMs.toLocaleString("en-US")} ms`],
    ["Tokens", `${run.inputTokens.toLocaleString("en-US")} in, ${run.outputTokens.toLocaleString("en-US")} out`],
    ["Retries", String(run.retries)],
    ["Run id", run.id, true],
    ["Event id", run.eventId ?? "None", true],
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${workflowName(run.module)} run`}
        description={run.summary ?? "This run left no summary."}
        actions={
          <Link href="/workflows" className="btn btn-secondary">
            Back to workflows
          </Link>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <StatusPill status={run.status} />
        {run.mode === "simulated" ? <StatusPill status="simulated" /> : null}
      </div>
      {run.error ? (
        <p
          className={`max-w-[68ch] break-words ${run.status === "failed" ? "rounded-md bg-bad-wash p-3 font-semibold text-bad" : "text-slate"}`}
        >
          {run.error}
        </p>
      ) : null}

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel title="Details">
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-2">
            {facts.map(([label, value, mono]) => (
              <div key={label} className="contents">
                <dt className="text-slate">{label}</dt>
                <dd className={`break-all ${mono ? "font-mono text-[13px]" : ""}`}>{value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel title="Output">
          <pre className="code-block max-h-[440px]" tabIndex={0} aria-label="Run output">
            {JSON.stringify(run.output ?? {}, null, 2)}
          </pre>
        </Panel>
      </div>

      <Panel title="Results">
        {artifacts.length === 0 ? (
          <p className="text-slate">This run produced no draft or message.</p>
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
    </div>
  );
}
