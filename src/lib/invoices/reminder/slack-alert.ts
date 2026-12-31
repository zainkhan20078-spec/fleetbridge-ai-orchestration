import { clip, escapeSlack, type SlackBlock } from "@/lib/integrations/slack";

export function buildReminderAlertBlocks(input: {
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
