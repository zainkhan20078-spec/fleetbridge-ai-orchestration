/**
 * Slack delivery adapter.
 *
 * Two logical channels are used:
 *   - #ar-alerts           (accounts receivable escalation, Module B)
 *   - #daily-dispatch-log  (executive dispatch audit, Module C)
 *
 * Incoming webhooks are used so no bot token is required. Requests are timeout
 * bounded, retried once on transport failure, and validated against Slack's
 * plain-text `ok` response.
 */
import { BRAND, SLACK_CONFIG } from "@/lib/config";

export type SlackDelivery = {
  mode: "live" | "simulated";
  reference: string;
  channel: string;
  url: string | null;
};

export class SlackIntegrationError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
    this.name = "SlackIntegrationError";
  }
}

export type SlackBlock = Record<string, unknown>;

type SlackTarget = "ar" | "dispatch";

const resolveWebhook = (target: SlackTarget): string =>
  target === "ar" ? SLACK_CONFIG.arWebhookUrl : SLACK_CONFIG.dispatchWebhookUrl;

export const resolveChannel = (target: SlackTarget): string =>
  target === "ar" ? SLACK_CONFIG.arChannel : SLACK_CONFIG.dispatchChannel;

/** Keeps customer text from forming `<!channel>` mentions or disguised links. */
export const escapeSlack = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function postOnce(
  webhookUrl: string,
  payload: Record<string, unknown>,
): Promise<Response> {
  return fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
}

export async function postSlackMessage(input: {
  target: SlackTarget;
  text: string;
  blocks?: SlackBlock[];
}): Promise<SlackDelivery> {
  const channel = resolveChannel(input.target);
  const webhookUrl = resolveWebhook(input.target);

  if (!webhookUrl) {
    return {
      mode: "simulated",
      reference: `sim-slack-${Date.now().toString(36)}`,
      channel,
      url: null,
    };
  }

  const payload: Record<string, unknown> = {
    channel,
    text: input.text,
    username: "Liveryline",
    icon_emoji: ":black_sedan:",
    ...(input.blocks && input.blocks.length > 0 ? { blocks: input.blocks } : {}),
  };

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await postOnce(webhookUrl, payload);
      if (!response.ok) {
        throw new Error(`Slack webhook returned HTTP ${response.status}`);
      }
      const body = (await response.text()).trim();
      if (body && body !== "ok") {
        throw new Error(`Slack webhook rejected payload: ${body}`);
      }
      return {
        mode: "live",
        reference: `slack-${channel.replace("#", "")}-${Date.now().toString(36)}`,
        channel,
        url: null,
      };
    } catch (error) {
      lastError = error;
      if (attempt === 0) await sleep(400);
    }
  }

  throw new SlackIntegrationError(
    `Slack delivery to ${channel} failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    lastError,
  );
}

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

/** Executive summary card for #daily-dispatch-log. */
export function buildDispatchAuditBlocks(input: {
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
        { type: "mrkdwn", text: `*Sheet row*\n${input.sheetReference}` },
      ],
    },
    ...(input.anomalyLines.length > 0
      ? [{ type: "section", text: { type: "mrkdwn", text: escapeSlack(input.anomalyLines.join("\n")) } }]
      : []),
    { type: "divider" },
    {
      type: "section",
      text: { type: "mrkdwn", text: `*Executive summary*\n${escapeSlack(input.summary)}` },
    },
  ];
}

/** High-priority AR card for #ar-alerts. */
export function buildArEscalationBlocks(input: {
  corporateName: string;
  invoiceNumber: string;
  balanceDue: string;
  daysPastDue: number;
  escalationLevel: string;
  draftUrl: string;
  gmailUrl: string | null;
}): SlackBlock[] {
  const fields: SlackBlock[] = [
    { type: "mrkdwn", text: `*Account*\n${escapeSlack(input.corporateName)}` },
    { type: "mrkdwn", text: `*Invoice*\n${escapeSlack(input.invoiceNumber)}` },
    { type: "mrkdwn", text: `*Balance due*\n${input.balanceDue}` },
    { type: "mrkdwn", text: `*Days past due*\n${input.daysPastDue}` },
  ];

  const blocks: SlackBlock[] = [
    {
      type: "header",
      text: { type: "plain_text", text: "AR reminder ready for review", emoji: false },
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `*Priority*: ${input.escalationLevel.toUpperCase()}. Review before sending.`,
        },
      ],
    },
    { type: "divider" },
    { type: "section", fields },
    {
      type: "actions",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "Open console draft", emoji: false },
          url: input.draftUrl,
          style: "primary",
        },
        ...(input.gmailUrl
          ? [
              {
                type: "button",
                text: { type: "plain_text", text: "Open in Gmail", emoji: false },
                url: input.gmailUrl,
              },
            ]
          : []),
      ],
    },
  ];

  return blocks;
}
