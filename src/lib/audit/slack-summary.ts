import { BRAND } from "@/lib/config";
import { clip, escapeSlack, type SlackBlock } from "@/lib/integrations/slack";

type Anomaly = { severity: "critical" | "elevated" | "watch"; category: string; detail: string };

const SEVERITY_ORDER = ["critical", "elevated", "watch"];

const MAX_LISTED = 5;

/** The problems by name, most severe first and incidents ahead of equals. */
export const anomalyLines = (anomalies: Anomaly[]): string[] => {
  const rank = (item: Anomaly): number =>
    SEVERITY_ORDER.indexOf(item.severity) * 2 + (/incident|safety/i.test(item.category) ? 0 : 1);
  const listed = [...anomalies]
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MAX_LISTED)
    .map((item) => {
      const severity = item.severity[0].toUpperCase() + item.severity.slice(1);
      return `${severity}, ${item.category}: ${item.detail}`.replace(/\s+/g, " ").slice(0, 300);
    });
  const rest = anomalies.length - listed.length;
  return rest > 0 ? [...listed, `and ${rest} more under Workflows, Audit history`] : listed;
};

export function buildAuditSummaryBlocks(input: {
  auditDate: string;
  totalTrips: number;
  revenue: string;
  toneScore: string;
  responseGrade: string;
  anomalies: number;
  anomalyLines: string[];
  summary: string;
  sheetReference: string;
}): SlackBlock[] {
  return [
    {
      type: "header",
      text: { type: "plain_text", text: "Daily audit", emoji: false },
    },
    {
      type: "context",
      elements: [
        { type: "mrkdwn", text: `*${BRAND.name}*, Las Vegas, ${input.auditDate}` },
      ],
    },
    { type: "divider" },
    {
      type: "section",
      fields: [
        { type: "mrkdwn", text: `*Trips*\n${input.totalTrips}` },
        { type: "mrkdwn", text: `*Revenue*\n${input.revenue}` },
        { type: "mrkdwn", text: `*Tone*\n${input.toneScore} / 5` },
        { type: "mrkdwn", text: `*Response*\n${escapeSlack(input.responseGrade)}` },
        { type: "mrkdwn", text: `*Anomalies*\n${input.anomalies}` },
        { type: "mrkdwn", text: clip(`*Sheet row*\n${escapeSlack(input.sheetReference)}`, 2000) },
      ],
    },
    ...(input.anomalyLines.length > 0
      ? [{ type: "section", text: { type: "mrkdwn", text: clip(escapeSlack(input.anomalyLines.join("\n")), 3000) } }]
      : []),
    { type: "divider" },
    {
      type: "section",
      text: { type: "mrkdwn", text: clip(`*Executive summary*\n${escapeSlack(input.summary)}`, 3000) },
    },
  ];
}
