import { callApi, type Outcome } from "@/components/actions/call-api";
import {
  checkOverdueInvoices,
  OVERDUE_CHECK_WARNING,
  requestDailyAudit,
} from "@/components/actions/job-actions";

export type MenuDraft = { id: string; name: string; purpose: string };

export type Option = {
  id: string;
  group: "Go to" | "Actions" | "Drafts waiting";
  label: string;
  detail?: string;
  href?: string;
  run?: () => Promise<Outcome>;
  warning?: string;
};

const PAGES = [
  ["/", "Overview"],
  ["/outbox", "Drafts"],
  ["/operations", "Operations"],
  ["/events", "Events"],
  ["/workflows", "Workflows"],
  ["/knowledge", "Knowledge"],
  ["/architecture", "Architecture"],
];

const SAMPLE: Option = {
  id: "sample",
  group: "Actions",
  label: "Deliver a sample booking",
  detail: "Sample data",
  run: () => callApi("/api/simulate", { scenario: "quote-sedan" }),
};

/** Every option whose label, detail or group contains the search. */
export const matchingOptions = (drafts: MenuDraft[], sample: boolean, query: string): Option[] => {
  const all: Option[] = [
    ...PAGES.map(([href, label]): Option => ({ id: `go-${label}`, group: "Go to", label, href })),
    { id: "audit", group: "Actions", label: "Run daily audit", run: requestDailyAudit },
    { id: "check-overdue", group: "Actions", label: "Check overdue invoices", run: checkOverdueInvoices, warning: OVERDUE_CHECK_WARNING },
    ...(sample ? [SAMPLE] : []),
    ...drafts.map((draft): Option => ({
      id: `draft-${draft.id}`,
      group: "Drafts waiting",
      label: draft.name,
      detail: draft.purpose,
      href: `/outbox?tab=waiting&artifact=${draft.id}`,
    })),
  ];
  const term = query.trim().toLowerCase();
  return term ? all.filter((o) => `${o.label} ${o.detail ?? ""} ${o.group}`.toLowerCase().includes(term)) : all;
};
