import type { Metadata } from "next";
import { TableScroll } from "@/components/table-scroll";
import { PageHeader, Panel } from "@/components/ui";
import { WORKFLOW_CONFIG } from "@/lib/config";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Architecture" };

const STEPS = [
  {
    name: "Event",
    body: "Dispatch sends a booking, cancellation, invoice, payment or shift. It is stored before anything else happens, and a repeat of the same event id is ignored.",
  },
  {
    name: "Check",
    body: `The fields are validated. Invoices go further only after ${WORKFLOW_CONFIG.arEscalationDays} days past due. Shifts are saved for the daily audit.`,
  },
  {
    name: "Price",
    body: "For bookings, the console works out the fare from its price table and compares it with the dispatch fare. Claude never does arithmetic.",
  },
  {
    name: "Write",
    body: "Claude writes the draft from the facts and the knowledge documents. Without a key, or if the call fails, a template writes it. In code, booking letters are module A.",
  },
  {
    name: "Approve",
    body: "A person approves or rejects each email draft. The console never sends email.",
  },
];

const ENDPOINTS = [
  ["POST", "/api/webhooks/limo-anywhere", "Receives events from dispatch.", "Webhook signature"],
  ["GET, POST", "/api/cron/ar-escalation", "Scheduled check for overdue invoices.", "Cron secret"],
  ["GET, POST", "/api/cron/daily-audit", "Scheduled daily audit.", "Cron secret"],
  ["POST", "/api/auth/login, /api/auth/logout", "Starts and ends a console session.", "Public"],
  ["GET", "/api/health", "Reports whether the database answers.", "Public"],
  ["POST", "/api/artifacts/:id/review", "Records an approval or rejection.", "Session"],
  ["POST", "/api/actions/ar-sweep, /api/actions/daily-audit", "Runs those two jobs from the console.", "Session"],
  ["POST", "/api/invoices/:id/escalate", "Drafts a reminder for one invoice.", "Session"],
  ["POST", "/api/events/:id/replay", "Processes a stored event again under a new id.", "Session"],
  ["POST", "/api/simulate", "Delivers a sample event. Off in production unless demo mode is on.", "Session"],
  ["GET, PUT", "/api/knowledge", "Reads or saves knowledge documents.", "Session"],
  ["GET", "/api/knowledge/revisions", "Lists earlier versions of a document.", "Session"],
  ["GET, POST", "/api/quote", "Works out a fare without writing anything.", "Session"],
  ["GET", "/api/events, /api/runs, /api/artifacts, /api/metrics", "Read the same data the console shows.", "Session"],
];

const ACCESS = [
  ["Session", "With CONSOLE_PASSWORD set, every page and API needs a signed in session."],
  [
    "No password",
    "The console is open in development and demo mode. In production it refuses to serve until the password is set.",
  ],
  [
    "Webhook",
    "Signed with LIMO_ANYWHERE_WEBHOOK_SECRET. Production without demo mode refuses events if the secret is missing.",
  ],
  ["Cron", "Needs CRON_SECRET as a bearer token. Production without demo mode refuses calls if it is missing."],
];

export default function ArchitecturePage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Architecture" description="How an event becomes a draft that a person approves." />

      <Panel title="From event to approval">
        <ol className="flex flex-col gap-4 xl:flex-row">
          {STEPS.map((step) => (
            <li key={step.name} className="border-l-4 border-coach pl-4 xl:flex-1 xl:border-l-0 xl:border-t-4 xl:pl-0 xl:pt-3">
              <h3 className="font-bold">{step.name}</h3>
              <p className="max-w-[68ch] text-sm text-slate">{step.body}</p>
            </li>
          ))}
        </ol>
      </Panel>

      <Panel title="Endpoints" bodyClassName="">
        <TableScroll label="Endpoints">
          <table className="data-table">
            <thead>
              <tr>
                <th>Method</th>
                <th>Path</th>
                <th>What it does</th>
                <th>Access</th>
              </tr>
            </thead>
            <tbody>
              {ENDPOINTS.map(([method, path, purpose, access]) => (
                <tr key={path}>
                  <td className="whitespace-nowrap font-mono text-[13px]">{method}</td>
                  <td className="min-w-[260px] font-mono text-[13px]">{path}</td>
                  <td className="min-w-[240px]">{purpose}</td>
                  <td className="whitespace-nowrap">{access}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Panel>

      <Panel title="Access rules">
        <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_minmax(0,1fr)] sm:gap-y-3">
          {ACCESS.map(([name, rule]) => (
            <div key={name} className="contents">
              <dt className="font-bold">{name}</dt>
              <dd className="mb-3 max-w-[68ch] break-words sm:mb-0">{rule}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}
