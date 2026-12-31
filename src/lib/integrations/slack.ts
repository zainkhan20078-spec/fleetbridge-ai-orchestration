import { SLACK_CONFIG } from "@/lib/config";

type SlackDelivery = {
  mode: "live" | "simulated";
  reference: string;
  channel: string;
  url: string | null;
};

export class SlackIntegrationError extends Error {
  constructor(message: string) {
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
export function advice(target: SlackTarget, status: number, body: string): string {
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
export const clip = (value: string, max: number): string =>
  value.length <= max ? value : `${value.slice(0, max - 3).replace(/&[a-z]{0,3}$/, "")}...`;
