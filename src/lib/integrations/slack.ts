/**
 * Slack delivery adapter.
 *
 * Two logical channels are used:
 *   - #ar-alerts           (accounts receivable escalation, Module B)
 *   - #daily-dispatch-log  (executive dispatch audit, Module C)
 *
 * Incoming webhooks are used so no bot token is required. Requests are timeout
 * bounded and validated against Slack's plain-text `ok` response. The webhook
 * address is a credential and never appears in an error.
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

const TIMEOUT_MS = 8000;
/** The longest a 429's Retry-After is waited out inside a request. */
const MAX_WAIT_MS = 10_000;

const variable = (target: SlackTarget): string =>
  target === "ar" ? "SLACK_AR_WEBHOOK_URL (or SLACK_WEBHOOK_URL)" : "SLACK_DISPATCH_WEBHOOK_URL (or SLACK_WEBHOOK_URL)";

/** What the owner should do about Slack's answer. Never contains the address. */
function advice(target: SlackTarget, status: number, body: string): string {
  const replace = `create a new incoming webhook in your Slack app and put it in ${variable(target)}`;
  // Only Slack's own short codes are repeated.
  const code = /^[a-z_]{1,60}$/.test(body) ? body : `HTTP ${status}`;
  if (status === 429) return "Slack says there have been too many messages. Wait a minute and try again.";
  if (status >= 500) return `Slack had a problem (${code}). Check the channel before trying again, then wait a few minutes.`;
  if (code === "channel_is_archived") return `The channel is archived (${code}). Unarchive it, or ${replace}.`;
  if (code === "channel_not_found") return `The channel no longer exists (${code}): ${replace} for a channel that does.`;
  if (/action_prohibited|posting_to_general_channel_denied|team_disabled/.test(code)) {
    return `Slack refused the post (${code}). Ask your Slack workspace admin to allow it, or choose another channel.`;
  }
  if (/invalid_payload|invalid_blocks|no_text/.test(code)) {
    return `Slack rejected the message itself (${code}). This is a fault in Liveryline; report it.`;
  }
  return `Slack does not accept this webhook (${code}): ${replace}.`;
}

/** Failures that happen before anything is sent, so a second try cannot post twice. */
const neverSent = (error: unknown): boolean => {
  const code = (error as { cause?: { code?: string } } | null)?.cause?.code ?? "";
  return /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|UND_ERR_CONNECT_TIMEOUT/.test(code);
};

const webhookOf = (target: SlackTarget): string => {
  const url = resolveWebhook(target);
  // fetch quotes a bad address in its error, and the address is a credential.
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    throw new SlackIntegrationError(
      `${variable(target)} is not a web address. Copy the whole webhook URL, starting with https://, from your Slack app.`,
    );
  }
  return url;
};

const send = (webhookUrl: string, payload: Record<string, unknown>): Promise<Response> =>
  fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });

/**
 * Posts once. A second attempt is made only when the first certainly did not
 * arrive (Slack said 429, or no connection was made): a webhook cannot tell a
 * repeat from a new message.
 */
export async function postSlackMessage(input: {
  target: SlackTarget;
  text: string;
  blocks?: SlackBlock[];
}): Promise<SlackDelivery> {
  const channel = resolveChannel(input.target);

  if (!resolveWebhook(input.target)) {
    return {
      mode: "simulated",
      reference: `sim-slack-${Date.now().toString(36)}`,
      channel,
      url: null,
    };
  }

  const webhookUrl = webhookOf(input.target);
  // An incoming webhook ignores channel, username and icon: the Slack app sets them.
  const payload: Record<string, unknown> = {
    text: input.text,
    ...(input.blocks && input.blocks.length > 0 ? { blocks: input.blocks } : {}),
  };
  const fail = (reason: string) => new SlackIntegrationError(`Slack delivery to ${channel} failed. ${reason}`);

  for (let attempt = 0; ; attempt += 1) {
    let response: Response;
    let body: string;
    try {
      response = await send(webhookUrl, payload);
      body = (await response.text()).trim();
    } catch (error) {
      if (!neverSent(error)) {
        throw fail("Slack did not answer. The message may have been posted, so check the channel before trying again.");
      }
      if (attempt > 0) throw fail("Could not reach Slack. Check the internet connection and try again.");
      await sleep(400);
      continue;
    }

    if (response.ok && (body === "" || body === "ok")) {
      return {
        mode: "live",
        reference: `slack-${channel.replace("#", "")}-${Date.now().toString(36)}`,
        channel,
        url: null,
      };
    }
    const wait = Number(response.headers.get("retry-after") ?? 1) * 1000;
    if (response.status === 429 && attempt === 0 && wait <= MAX_WAIT_MS) {
      await sleep(wait);
      continue;
    }
    throw fail(advice(input.target, response.status, body));
  }
}

/**
 * Asks Slack whether a webhook exists without posting: an empty message is
 * refused as empty by a working webhook, and as unknown by a removed one.
 */
export async function checkSlackWebhook(target: SlackTarget): Promise<void> {
  const webhookUrl = webhookOf(target);
  let response: Response;
  try {
    response = await send(webhookUrl, {});
  } catch {
    throw new SlackIntegrationError("Could not reach Slack. Check the internet connection and try again.");
  }
  const body = (await response.text()).trim();
  if (response.status === 400 && /^(no_text|invalid_payload|missing_text_or_fallback_or_attachments)$/.test(body)) return;
  throw new SlackIntegrationError(advice(target, response.status, body));
}

/** Cuts to Block Kit's limit without leaving half of an escaped character. */
const clip = (value: string, max: number): string =>
  value.length <= max ? value : `${value.slice(0, max - 3).replace(/&[a-z]{0,3}$/, "")}...`;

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
    { type: "mrkdwn", text: clip(`*Account*\n${escapeSlack(input.corporateName)}`, 2000) },
    { type: "mrkdwn", text: clip(`*Invoice*\n${escapeSlack(input.invoiceNumber)}`, 2000) },
    { type: "mrkdwn", text: `*Balance due*\n${input.balanceDue}` },
    { type: "mrkdwn", text: `*Days past due*\n${input.daysPastDue}` },
  ];

  // Slack refuses the whole message if a button's address is not a web address.
  const button = (label: string, url: string | null, extra: SlackBlock = {}): SlackBlock[] =>
    url && /^https?:\/\/\S+$/.test(url) && url.length <= 3000
      ? [{ type: "button", text: { type: "plain_text", text: label, emoji: false }, url, ...extra }]
      : [];
  const buttons = [
    ...button("Open console draft", input.draftUrl, { style: "primary" }),
    ...button("Open Gmail drafts", input.gmailUrl),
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
    ...(buttons.length > 0 ? [{ type: "actions", elements: buttons }] : []),
  ];

  return blocks;
}
