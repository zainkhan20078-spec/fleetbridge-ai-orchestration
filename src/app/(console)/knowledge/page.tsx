import type { Metadata } from "next";
import Link from "next/link";
import { KnowledgeEditor } from "@/components/knowledge/knowledge-editor";
import { Empty, PageHeader, Panel } from "@/components/ui/primitives";
import { TableScroll } from "@/components/ui/table-scroll";
import { listPricingRules } from "@/lib/bookings/rate-store";
import { buildSystemPrompt } from "@/lib/claude/system-prompt";
import { INTEGRATION_STATUS } from "@/lib/config";
import { listKnowledge, listKnowledgeRevisions } from "@/lib/knowledge/documents";
import { formatUsd } from "@/lib/money";
import { formatShortDateTime } from "@/lib/time";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Knowledge" };

export default async function KnowledgePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { doc } = await searchParams;
  const [documents, rules] = await Promise.all([listKnowledge(), listPricingRules()]);
  const active = documents.find((item) => item.slug === doc) ?? documents[0];
  const revisions = active ? await listKnowledgeRevisions(active.slug) : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Knowledge"
        description={
          INTEGRATION_STATUS.anthropic
            ? "What Claude is told before it writes. A change applies to the next draft, not to drafts already written."
            : "What Claude is told before it writes. Claude is not connected, so drafts come from templates that do not read this."
        }
      />

      {!active ? (
        <Panel>
          <Empty title="No documents" body="The knowledge base is empty. Seed the database to restore the defaults." />
        </Panel>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <nav aria-label="Documents" className="panel overflow-hidden">
            <ul className="divide-y divide-line">
              {documents.map((item) => (
                <li key={item.slug}>
                  <Link
                    href={`/knowledge?doc=${item.slug}`}
                    aria-current={item.slug === active.slug ? "page" : undefined}
                    className={`block border-l-4 px-4 py-3 ${
                      item.slug === active.slug ? "border-coach bg-page" : "border-transparent hover:bg-sunken"
                    }`}
                  >
                    <span className="block font-bold">{item.name}</span>
                    <span className="block text-[13px] text-slate">Version {item.version}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <KnowledgeEditor
            key={active.slug}
            claudeConnected={INTEGRATION_STATUS.anthropic}
            document={{
              slug: active.slug,
              name: active.name,
              description: active.description,
              xmlContent: active.xmlContent,
              version: active.version,
              updated: formatShortDateTime(active.updatedAt),
            }}
            revisions={revisions.map((revision) => ({
              version: revision.version,
              xmlContent: revision.xmlContent,
              replaced: formatShortDateTime(revision.createdAt),
            }))}
          />
        </div>
      )}

      <details className="panel px-5 py-3.5">
        <summary className="cursor-pointer font-bold">Prices used for fare checks</summary>
        <div className="-mx-5 mt-3 border-t border-line">
          <TableScroll label="Prices used for fare checks">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th className="num">Airport flat rate</th>
                  <th className="num">Hourly minimum</th>
                  <th className="num">Per mile</th>
                  <th className="num">Gratuity</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id}>
                    <td className="min-w-[180px]">
                      <span className="font-semibold">{rule.displayName}</span>
                      <span className="block text-[13px] text-slate">
                        {rule.passengerCapacity} passengers, {rule.baggageCapacity} bags
                      </span>
                    </td>
                    <td className="num">{formatUsd(rule.flatAirportRate)}</td>
                    <td className="num">{formatUsd(rule.hourlyMinimum)}</td>
                    <td className="num">{formatUsd(rule.perMileRate)}</td>
                    <td className="num">{Number(rule.gratuityPct).toFixed(0)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </div>
      </details>
      <details className="panel px-5 py-3.5">
        <summary className="cursor-pointer font-bold">Full instructions sent to Claude</summary>
        <pre className="code-block mt-3 max-h-[460px] whitespace-pre-wrap" tabIndex={0} aria-label="Full instructions">
          {buildSystemPrompt(documents.map(({ slug, name, xmlContent }) => ({ slug, name, xmlContent })))}
        </pre>
      </details>
    </div>
  );
}
