import Link from "next/link";
import { formatDateTime } from "@/lib/time";
import type { ConnectionProblem } from "@/lib/workflows/connections";

export function ConnectionAlert({ problems, id = "connection-heading" }: { problems: ConnectionProblem[]; id?: string }) {
  if (problems.length === 0) return null;
  return (
    <section aria-labelledby={id} className="rounded-md bg-lamp-wash p-5 text-lamp-ink">
      <h2 id={id} className="text-lg font-bold">
        A connection needs attention
      </h2>
      <ul className="mt-2 divide-y divide-lamp/40">
        {problems.map((problem) => (
          <li key={problem.service} className="flex flex-wrap items-center gap-x-4">
            <span className="min-w-0 flex-1 basis-72 break-words py-2">
              <span className="font-bold">{problem.service}.</span> {problem.advice}
              <span className="block text-sm">Since {formatDateTime(problem.since)}</span>
            </span>
            <Link
              href={`/workflows/${problem.runId}`}
              aria-label={`Open run for ${problem.service}`}
              className="link ml-auto inline-flex min-h-11 items-center"
            >
              Open run
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
