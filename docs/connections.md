# Connecting real accounts

For the person who connects Claude, Google and Slack, with a developer's help if wanted.

Set up with test accounts first: a test mailbox, a copy of the sheet and a private Slack channel. Then check them with one command.

**Keys and webhook addresses go only in the `.env` file on the computer that runs Liveryline. Never paste them into a chat, an email, a screenshot or GitHub.** If one leaks, delete it where you made it and make a new one.

## What costs money

| Account | Cost |
| --- | --- |
| Claude API | Paid for each use ([pricing](https://platform.claude.com/docs/en/about-claude/pricing)). |
| Google Workspace | A paid subscription per user; there is a 14-day trial ([pricing](https://workspace.google.com/pricing)). A free @gmail.com address does not work with this setup. |
| Gmail and Sheets APIs | No extra charge at this volume ([Sheets limits](https://developers.google.com/workspace/sheets/api/limits), [Gmail limits](https://developers.google.com/workspace/gmail/api/reference/quota)). |
| Slack | The free plan is enough to start. It allows 10 apps and shows 90 days of history ([limits](https://slack.com/help/articles/115002422943-Usage-limits-for-free-workspaces)). |

## First

1. In the project folder, copy `.env.example` to `.env`. Fill it in as you go.
2. Set `DATABASE_URL` and run `npm run db:migrate` (see [Deployment](deployment.md)).

## Claude

1. Sign up at [platform.claude.com](https://platform.claude.com/), add billing, and set a monthly spend limit.
2. [Create an API key](https://platform.claude.com/docs/en/get-api-key) and put it in `ANTHROPIC_API_KEY`.

## Google (Gmail and Sheets)

You need to be, or have help from, a Workspace super administrator. Source: [Google's credential steps](https://developers.google.com/workspace/guides/create-credentials).

1. In [Google Cloud Console](https://console.cloud.google.com/), make a project.
2. In that project, enable the **Gmail API** and the **Google Sheets API**.
3. Go to **IAM & Admin > Service Accounts** and create a service account. It needs no roles.
4. Open it, then **Keys > Add key > Create new key > JSON**. A file downloads. If Google says key creation is disabled, your organization blocks it by default; an organization policy administrator has to [allow it for this project](https://docs.cloud.google.com/resource-manager/docs/secure-by-default-organizations).
5. From the file, copy `client_email` to `GOOGLE_SERVICE_ACCOUNT_EMAIL` and the whole `private_key` value to `GOOGLE_PRIVATE_KEY`, in double quotes, keeping each `\n`. Then delete the file or lock it away.
6. Copy the service account's numeric **Client ID** (shown on its page, also `client_id` in the file).
7. In the [Admin console](https://admin.google.com/), go to **Security > Access and data control > API controls > Manage Domain Wide Delegation > Add new**. Paste the Client ID and these two scopes, separated by a comma, then **Authorize**:
   `https://www.googleapis.com/auth/gmail.compose,https://www.googleapis.com/auth/spreadsheets`
   A change usually takes minutes and can take up to 24 hours.
8. Put the test mailbox's address in `GOOGLE_IMPERSONATED_USER`. Drafts appear there.
9. Signed in as that mailbox, make a Google Sheet (not an uploaded Excel file). Name a tab `Daily Dispatch Audit`. In row 1, type the column names listed as `AUDIT_SHEET_COLUMNS` in [sheet.ts](../src/lib/audit/sheet.ts), one per column.
10. Put the sheet's address, or the part between `/d/` and `/edit`, in `GOOGLE_SHEET_ID`. If someone else owns the sheet, share it with the mailbox as **Editor**.

The `gmail.compose` scope [also allows sending](https://developers.google.com/workspace/gmail/api/auth/scopes). Liveryline has no send call, but anyone holding the key could send, so guard it.

## Slack

Source: [Slack's incoming webhook steps](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/).

1. At [api.slack.com/apps](https://api.slack.com/apps), create an app from scratch in your workspace.
2. Open **Incoming Webhooks** and switch it on.
3. **Add New Webhook to Workspace**, pick the channel for invoice alerts, and copy the address to `SLACK_AR_WEBHOOK_URL`.
4. Do it again for the daily audit channel: `SLACK_DISPATCH_WEBHOOK_URL`.

The channel, name and picture are fixed by the webhook and the Slack app. `SLACK_AR_CHANNEL` and `SLACK_DISPATCH_CHANNEL` are only labels in the console.

## Check

1. Run `npm run check:connections`. It writes nothing. Each line says `Works`, `Not set up` or `Problem:` with what to do. It asks Claude one tiny question, which costs very little.
2. When there are no problems, run `npm run check:connections -- --send`. It makes one draft to the test mailbox itself, one sheet row and one message in each Slack channel, all marked `LIVERYLINE CONNECTION TEST`. Look at each, then delete them.
3. Restart the app. The sidebar shows what is connected.
4. When the test accounts work, repeat with the real ones.

The command reads the same `.env` files as `npm run dev`. To read those of `npm start`, set `NODE_ENV=production` first.

**"Open Gmail drafts"** opens the Drafts folder of the mailbox, newest first. Gmail publishes no link to a single draft. Your browser must be signed in to that mailbox.

## Practice with pretend accounts

`npm run sandbox` runs the whole app against local stand-ins for Claude, Gmail, Sheets and Slack, with throwaway keys made at each start. It needs no accounts, reads no `.env` file and sends nothing outside your computer.

- The app is at http://127.0.0.1:3000 (the console password is printed at start). Set `PORT` or `SANDBOX_PORT` to use other ports.
- http://127.0.0.1:4010 shows what arrived: drafts, the sheet, Slack messages and Claude calls. It also runs the connection check.
- Break things with the buttons there, or by command. `on=0` switches one off and `clear=1` all of them.

```sh
curl -d service=google -d kind=not_shared http://127.0.0.1:4010/faults
curl -d clear=1 http://127.0.0.1:4010/faults
```

| `service` | `kind` |
| --- | --- |
| `google` | `wrong_key`, `delegation`, `api_disabled`, `not_shared`, `missing_tab`, `rate_limited`, `down`, `slow` |
| `slack` | `revoked`, `archived`, `rate_limited`, `down`, `slow` |
| `claude` | `auth`, `model`, `rate_limit`, `spend_cap`, `overloaded`, `server_error`, `timeout`, `drop`, `refusal`, `max_tokens`, `invalid_json` |

The stand-ins follow the published rules, not the real services, so passing here does not replace the check above.
