import Link from "next/link";
import { workflowName } from "@/components/labels";
import { StatusPill } from "@/components/ui/primitives";
import { TableScroll } from "@/components/ui/table-scroll";
import { formatShortDateTime } from "@/lib/time";
import type { RunRow } from "@/lib/workflows/runs";

export function writer(mode: string): string {
  if (mode === "live") return "Claude";
  if (mode === "degraded") return "Template, Claude failed";
  if (mode === "template") return "Template";
  if (mode === "none") return "Nothing written";
  return "Simulated";
}

function Result({ run }: { run: RunRow }) {
  return (
    <>
      {run.summary ?? "No summary"}
      {run.status === "failed" && run.error ? (
        <span className="block max-w-[60ch] break-words text-[13px] text-bad">{run.error}</span>
      ) : null}
    </>
  );
}

function Started({ run }: { run: RunRow }) {
  return (
    <Link href={`/workflows/${run.id}`} className="link whitespace-nowrap">
      {formatShortDateTime(run.startedAt)}
    </Link>
  );
}

export function RunsTable({ runs, label, showWorkflow = false }: { runs: RunRow[]; label: string; showWorkflow?: boolean }) {
  return (
    <>
      <ul aria-label={label} className="divide-y divide-line sm:hidden">
        {runs.map((run) => (
          <li key={run.id} className="px-5 py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 font-bold">{showWorkflow ? workflowName(run.module) : <Started run={run} />}</span>
              <StatusPill status={run.status} />
            </div>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 text-[13px] text-slate">
              <span>{writer(run.mode)}</span>
              {showWorkflow ? <Started run={run} /> : null}
            </div>
            <p className="mt-1 break-words text-sm">
              <Result run={run} />
            </p>
          </li>
        ))}
      </ul>
      <div className="max-sm:hidden">
        <TableScroll label={label}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Started</th>
                {showWorkflow ? <th>Workflow</th> : null}
                <th>Status</th>
                <th>Written by</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id}>
                  <td>
                    <Started run={run} />
                  </td>
                  {showWorkflow ? <td className="whitespace-nowrap">{workflowName(run.module)}</td> : null}
                  <td>
                    <StatusPill status={run.status} />
                  </td>
                  <td className="whitespace-nowrap text-slate">{writer(run.mode)}</td>
                  <td className="min-w-[220px]">
                    <Result run={run} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </div>
    </>
  );
}
