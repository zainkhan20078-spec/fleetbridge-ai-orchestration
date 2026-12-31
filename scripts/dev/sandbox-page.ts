/** The sandbox's local page: what arrived at the pretend services, and the fault switches. */
import type { LogEntry } from "../../tests/helpers/standins/anthropic/replies";
import { type Draft, openDraftsLink } from "../../tests/helpers/standins/google";
import type { SlackMessage } from "../../tests/helpers/standins/slack";

export type View = {
  appUrl: string;
  mailbox: string;
  drafts: Draft[];
  sheet: { tab: string; header: string[]; rows: { tab: string; cells: string[] }[] };
  slack: SlackMessage[];
  claude: LogEntry[];
  faults: Record<string, { kinds: readonly string[]; active: string[] }>;
  check: string | null;
};

const esc = (value: unknown): string =>
  String(value ?? "").replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** Slack's own escaping is undone first, as Slack does, and then everything is escaped for this page. */
const mrkdwn = (text: string): string =>
  esc(text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")).replace(/\*([^*\n]+)\*/g, "<b>$1</b>");

type Text = { text: string };

const link = (url: string): string =>
  url.startsWith("https://mail.google.com/")
    ? `/mail?link=${encodeURIComponent(url)}`
    : /^https?:\/\//.test(url)
      ? url
      : "#";

function block(item: Record<string, unknown>): string {
  if (item.type === "header") return `<h3>${mrkdwn((item.text as Text).text)}</h3>`;
  if (item.type === "divider") return "<hr>";
  if (item.type === "context") return `<p class="small">${(item.elements as Text[]).map((e) => mrkdwn(e.text)).join(" ")}</p>`;
  if (item.type === "actions") {
    return `<p>${(item.elements as { text: Text; url: string }[])
      .map((b) => `<a class="button" href="${esc(link(b.url))}" target="_blank" rel="noreferrer">${esc(b.text.text)}</a>`)
      .join(" ")}</p>`;
  }
  const fields = (item.fields as Text[] | undefined)?.map((f) => `<div>${mrkdwn(f.text)}</div>`).join("") ?? "";
  return `${item.text ? `<p>${mrkdwn((item.text as Text).text)}</p>` : ""}${fields ? `<div class="fields">${fields}</div>` : ""}`;
}

const claudeCall = (entry: LogEntry): string => {
  const reply = entry.response as {
    content?: { type: string; text?: string }[];
    usage?: { input_tokens: number; output_tokens: number };
    error?: { message: string };
  } | null;
  const answer =
    reply?.error?.message ??
    (reply?.content ?? []).filter((part) => part.type === "text").map((part) => part.text).join("\n");
  const usage = reply?.usage ? `${reply.usage.input_tokens} tokens in, ${reply.usage.output_tokens} out` : "no tokens";
  return `<details><summary>${esc(entry.at)} &middot; ${esc(entry.request.model)} &middot; ${entry.status || "no answer"} &middot; ${usage}</summary>
<h4>Instructions</h4><pre>${esc(entry.request.system)}</pre>
<h4>Prompt</h4><pre>${esc(entry.request.messages?.map((m) => m.content).join("\n\n"))}</pre>
<h4>Answer</h4><pre>${esc(answer || "(none)")}</pre></details>`;
};

const none = (what: string) => `<p class="small">No ${what} yet.</p>`;

export function renderPage(view: View): string {
  const channels = [...new Set(view.slack.map((m) => m.channel))];
  return `<!doctype html><meta charset="utf-8"><title>Pretend accounts</title>
<style>
body{font:14px system-ui,sans-serif;margin:24px;max-width:1100px}
.warn{background:#fff3cd;border:2px solid #b58900;padding:12px}
article{border:1px solid #ccc;border-radius:6px;padding:8px 14px;margin:8px 0}
pre{white-space:pre-wrap;background:#f6f6f6;padding:8px}
table{border-collapse:collapse;font-size:12px}td,th{border:1px solid #ccc;padding:4px;vertical-align:top;max-width:220px}
.small{color:#666;font-size:12px}.fields{display:grid;grid-template-columns:1fr 1fr;gap:6px;white-space:pre-line}
p{white-space:pre-line}.button{border:1px solid #888;border-radius:4px;padding:4px 10px;text-decoration:none}
form{display:inline}button{margin:2px}button.on{background:#c0392b;color:#fff}
</style>
<h1 class="warn">Pretend accounts: nothing here is real</h1>
<p><a href="${esc(view.appUrl)}" target="_blank" rel="noreferrer">Open the app</a> &middot; <a href="/">Refresh</a></p>

<h2>Break something</h2>
${Object.entries(view.faults)
  .map(
    ([service, { kinds, active }]) =>
      `<p><b>${esc(service)}</b> ${kinds
        .map(
          (kind) =>
            `<form method="post" action="/faults"><input type="hidden" name="service" value="${esc(service)}"><input type="hidden" name="kind" value="${esc(kind)}"><input type="hidden" name="on" value="${active.includes(kind) ? 0 : 1}"><button class="${active.includes(kind) ? "on" : ""}">${esc(kind.replace(/_/g, " "))}</button></form>`,
        )
        .join("")}</p>`,
  )
  .join("")}
<form method="post" action="/faults"><input type="hidden" name="clear" value="1"><button>Fix everything</button></form>

<h2>Connection check</h2>
<form method="post" action="/check"><button>Check (read only)</button></form>
<form method="post" action="/check"><input type="hidden" name="send" value="1"><button>Check and send a test item</button></form>
${view.check ? `<pre>${esc(view.check)}</pre>` : ""}

<h2>Gmail drafts of ${esc(view.mailbox)}</h2>
<p class="small">To test an "Open Gmail drafts" link from the app, copy its address and paste it here.</p>
<form action="/mail"><input name="link" size="70" placeholder="https://mail.google.com/mail/..."><button>Open</button></form>
${
  view.drafts
    .map(
      (d) =>
        `<article><p class="small">From: ${esc(d.headers.From)}\nTo: ${esc(d.headers.To)}\nCc: ${esc(d.headers.Cc ?? "")}</p><b>${esc(d.headers.Subject)}</b><pre>${esc(d.body)}</pre></article>`,
    )
    .reverse()
    .join("") || none("drafts")
}

<h2>Sheet tab "${esc(view.sheet.tab)}"</h2>
<div style="overflow:auto"><table><tr>${view.sheet.header.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>
${view.sheet.rows.map((row) => `<tr>${row.cells.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table></div>
${view.sheet.rows.length ? "" : none("rows")}

<h2>Slack</h2>
${
  channels
    .map(
      (channel) =>
        `<h3>${esc(channel)}</h3>${view.slack
          .filter((m) => m.channel === channel)
          .map(
            (m) =>
              `<article><p class="small">Liveryline &middot; ${esc(m.at)}</p>${m.payload.blocks?.map(block).join("") ?? `<p>${mrkdwn(m.payload.text ?? "")}</p>`}</article>`,
          )
          .join("")}`,
    )
    .join("") || none("messages")
}

<h2>Claude calls</h2>
${view.claude.map(claudeCall).reverse().join("") || none("calls")}`;
}

export const renderMailLink = (value: string, mailbox: string, drafts: Draft[]): string => {
  const { ok, reason } = openDraftsLink(value, mailbox);
  return `<!doctype html><meta charset="utf-8"><title>Pretend mailbox</title><body style="font:14px system-ui,sans-serif;margin:24px">
<h1>Pretend accounts: nothing here is real</h1>
<h2>${ok ? "Link opens" : "Link does not open"}</h2><p>${esc(reason)}</p>
${ok ? `<ol>${[...drafts].reverse().map((d) => `<li>${esc(d.headers.Subject)} (to ${esc(d.headers.To)})</li>`).join("")}</ol>` : ""}
<p><a href="/">Back</a></p>`;
};
