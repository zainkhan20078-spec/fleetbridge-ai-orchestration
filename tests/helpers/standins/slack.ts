/**
 * A strict local stand-in for Slack incoming webhooks, shared by the tests and
 * `npm run sandbox`. Limits and error words are Slack's:
 * https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/
 * https://docs.slack.dev/reference/block-kit/blocks
 */
import { randomBytes } from "node:crypto";
import { faultSwitches, listen, need, pause, type Answer, type Scripted } from "./shared";

export type SlackFault = "revoked" | "archived" | "rate_limited" | "down" | "slow";

export type SlackMessage = { at: string; channel: string; payload: { text?: string; blocks?: Record<string, unknown>[] } };

/** The Block Kit limits for what this app sends. */
export function checkBlocks(blocks: unknown): void {
  if (blocks === undefined) return;
  need(Array.isArray(blocks) && blocks.length > 0 && blocks.length <= 50, "block count");
  const text = (value: unknown, max: number, types = ["plain_text", "mrkdwn"]) => {
    const item = value as { type: string; text: string };
    need(item && types.includes(item.type), "text object type");
    need(typeof item.text === "string" && item.text.length >= 1 && item.text.length <= max, `text over ${max}`);
  };
  for (const block of blocks as Record<string, unknown>[]) {
    if (block.type === "header") text(block.text, 150, ["plain_text"]);
    else if (block.type === "section") {
      need(block.text || block.fields, "empty section");
      if (block.text) text(block.text, 3000);
      if (block.fields) {
        const fields = block.fields as unknown[];
        need(fields.length <= 10, "over 10 fields");
        fields.forEach((field) => text(field, 2000));
      }
    } else if (block.type === "context") {
      const elements = block.elements as unknown[];
      need(elements.length >= 1 && elements.length <= 10, "context elements");
      elements.forEach((element) => text(element, 3000));
    } else if (block.type === "actions") {
      const elements = block.elements as { type: string; text: unknown; url: string }[];
      need(elements.length >= 1 && elements.length <= 25, "action elements");
      for (const button of elements) {
        need(button.type === "button", "element type");
        text(button.text, 75, ["plain_text"]);
        need(/^https?:\/\/\S+$/.test(button.url) && button.url.length <= 3000, "button url");
      }
    } else need(block.type === "divider", `block type ${String(block.type)}`);
  }
}

type Options = { arChannel?: string; dispatchChannel?: string; slowMs?: number };

export async function startSlackStandin(options: Options = {}) {
  const hook = () => `https://hooks.slack.com/services/TPRETEND/B${randomBytes(4).toString("hex")}/${randomBytes(12).toString("hex")}`;
  const ar = { url: hook(), channel: options.arChannel ?? "#ar-alerts" };
  const dispatch = { url: hook(), channel: options.dispatchChannel ?? "#daily-dispatch-log" };
  const slowMs = options.slowMs ?? 12_000;
  const switches = faultSwitches<SlackFault>();
  const state = {
    messages: [] as SlackMessage[],
    scripted: [] as Scripted[],
    calls: 0,
    violations: [] as string[],
  };

  const server = await listen(async (request, url, raw) => {
    need(url.host === "hooks.slack.com", `unexpected host ${url.host}`);
    state.calls += 1;
    const reply = state.scripted.shift();
    if (reply?.delayMs) await pause(reply.delayMs);
    if (reply?.drop) return "drop";
    if (reply?.status) return [reply.status, reply.body ?? "", reply.headers];

    need(request.method === "POST" && String(request.headers["content-type"]).startsWith("application/json"), "method or type");
    const target = [ar, dispatch].find((item) => item.url === url.href);
    if (!target || switches.take("revoked")) return [404, "no_service"];
    if (switches.take("slow")) await pause(slowMs);
    if (switches.take("rate_limited")) return [429, "rate_limited", { "retry-after": "1" }];
    if (switches.take("down")) return [500, "rollup_error"];
    if (switches.take("archived")) return [410, "channel_is_archived"];

    const payload = JSON.parse(raw) as SlackMessage["payload"];
    const refusal = ((): Answer | null => {
      if (!payload.text && !payload.blocks) return [400, "no_text"];
      try {
        checkBlocks(payload.blocks);
        return null;
      } catch {
        return [400, "invalid_blocks"];
      }
    })();
    if (refusal) return refusal;
    state.messages.push({ at: new Date().toISOString(), channel: target.channel, payload });
    return [200, "ok"];
  }, state.violations);

  return {
    ...server,
    state,
    env: {
      SLACK_AR_WEBHOOK_URL: ar.url,
      SLACK_DISPATCH_WEBHOOK_URL: dispatch.url,
      SLACK_AR_CHANNEL: ar.channel,
      SLACK_DISPATCH_CHANNEL: dispatch.channel,
    },
    routes: { "hooks.slack.com": server.url },
    fault: switches.fault,
    clearFaults: switches.clearFaults,
    activeFaults: switches.activeFaults,
  };
}
