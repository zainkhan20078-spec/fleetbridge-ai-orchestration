# Configuration

For whoever installs Liveryline and needs to know what a setting does.

Configuration is by environment variable. `.env.example` lists them; copy it to `.env`. An empty value means the default.

`npm run dev` reads the `.env` files Next.js reads. `npm run db:migrate` reads `.env.local` then `.env`. `npm start` reads `.env.production.local`, `.env.local`, `.env.production` and `.env`. In those two, a variable already set in the shell wins. `npm run demo` blanks the credentials and secrets so that your real ones are not used.

A numeric value that is not a number, or is below the smallest allowed, falls back to the default.

## Database

| Variable | Default | Effect |
| --- | --- | --- |
| `DATABASE_URL` | none, required | Postgres connection string. The app and `next build` will not start without it; the build never connects. |
| `DATABASE_POOL_MAX` | `10` | Maximum pooled connections. |
| `POSTGRES_PASSWORD` | none | Read only by `compose.yaml`. Use URL-safe characters. |

## Access

| Variable | Default | Effect |
| --- | --- | --- |
| `CONSOLE_PASSWORD` | empty | Shared password. When set, pages and console APIs need a session. When empty, the console is open in development and demo mode, and answers 503 in production. |
| `SESSION_SECRET` | the password | Signs session cookies. Use a long random value. Changing it or the password ends every session. |
| `LIMO_ANYWHERE_WEBHOOK_SECRET` | empty | HMAC-SHA256 key for the webhook. When empty, unsigned events are accepted and marked unverified, except in production without demo mode, where the webhook answers 503. |
| `CRON_SECRET` | empty | Bearer secret for `/api/cron/*`. When empty, the routes are open, except in production without demo mode, where they answer 503. |
| `DEMO_MODE` | off | `true` lets production run without the secrets above, turns on sample events and loads sample data. Never use it with real data. |
| `SEED_DEMO_DATA` | on outside production and in demo mode | `true` loads sample shifts, invoices and messages on first use; any other value turns it off. Prices and knowledge documents are always loaded if missing. |

## Application

| Variable | Default | Effect |
| --- | --- | --- |
| `PUBLIC_APP_URL` | `http://localhost:3000` | Public address, used for links in Slack messages and accepted as an origin for writes. `NEXT_PUBLIC_APP_URL` is read if this is unset. |
| `PORT` | `3000` | Port for the demo and the servers. Not in `.env.example`. |
| `HOST` | `0.0.0.0` | Address `npm start` binds to. Not in `.env.example`. |
| `DEMO_DATA_DIR` | empty | Directory in which `npm run demo` keeps its database. Empty keeps it in memory. Not in `.env.example`. |

## Claude

| Variable | Default | Effect |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | empty | Without it, drafts and audits come from the built-in template and are marked simulated. |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-6` | Model id sent with each request. It must support [structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs); a [retired model](https://platform.claude.com/docs/en/about-claude/model-deprecations) fails every call. |
| `CLAUDE_MAX_TOKENS` | `16000` | Ceiling on output tokens, the model's thinking included. A booking asks for 1800 for its answer, an invoice 1400 and an audit 2000; 8000 is added for thinking and the lower of that and this ceiling is sent (never under 256 or over 21000). Only tokens used are billed. |
| `CLAUDE_TIMEOUT_MS` | `45000` | Timeout for one request. |
| `CLAUDE_MAX_RETRIES` | `3` | Retries after the first attempt. `0` disables them. |
| `CLAUDE_BASE_BACKOFF_MS` | `900` | Basis of the exponential retry delay, which is randomized. |
| `CLAUDE_MAX_BACKOFF_MS` | `20000` | Longest delay between attempts. |

## Google Workspace

Gmail drafts need the first three. The audit row also needs `GOOGLE_SHEET_ID`. See [Google setup](connections.md#google-gmail-and-sheets).

| Variable | Default | Effect |
| --- | --- | --- |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | empty | Service account with domain-wide delegation. |
| `GOOGLE_PRIVATE_KEY` | empty | Its private key, with line breaks written as `\n`. |
| `GOOGLE_IMPERSONATED_USER` | empty | Mailbox that receives the drafts. |
| `GMAIL_USER_ID` | `me` | Gmail API user id. |
| `GMAIL_DRAFT_SENDER_NAME` | `Personal Sedan Services Reservations` | Display name in the From header. |
| `GOOGLE_SHEET_ID` | empty | Audit workbook. |
| `GOOGLE_SHEETS_AUDIT_TAB` | `Daily Dispatch Audit` | Tab the row is appended to. |

## Slack

| Variable | Default | Effect |
| --- | --- | --- |
| `SLACK_AR_WEBHOOK_URL` | empty | Incoming webhook for invoice alerts. |
| `SLACK_DISPATCH_WEBHOOK_URL` | empty | Incoming webhook for audit summaries. |
| `SLACK_WEBHOOK_URL` | empty | Used for either of the two above when it is empty. |
| `SLACK_AR_CHANNEL` | `#ar-alerts` | Channel name shown in the console. The webhook decides where the message goes. |
| `SLACK_DISPATCH_CHANNEL` | `#daily-dispatch-log` | The same, for audits. |

The sidebar shows Slack as live only when both destinations have a webhook.

## Operator details and policy

| Variable | Default | Effect |
| --- | --- | --- |
| `DISPATCH_DRAFT_TO` | `dispatch@personalsedanservices.com` | Recipient of a booking draft with no passenger email, and copy on invoice reminders. |
| `RESERVATIONS_PHONE` | `(702) 555-0140` | Phone number in drafts. |
| `PAYMENT_INSTRUCTIONS` | empty | How to pay, in plain text of at most 500 characters; longer text is ignored. Written verbatim in reminders after "How to pay:". When empty, the letter asks the customer to call or reply, and the draft says that no payment instructions are set. |
| `OPERATIONS_TIMEZONE` | `America/Los_Angeles` | Time zone for displayed times and for incoming times without an offset. |
| `AR_ESCALATION_DAYS` | `30` | An invoice is escalated when days past due exceeds this. Smallest value 1. |
| `AUDIT_LOOKBACK_HOURS` | `24` | Window the daily audit covers. Smallest value 1. |

The operator name, Personal Sedan Services, is set in `src/lib/config.ts`.

## Development tools

Read by the scripts that run on a developer's machine, never by the app in production.

| Variable | Default | Effect |
| --- | --- | --- |
| `DEMO_DB_PORT` | any free port | Port of the in-process database started by `npm run demo`. The browser tests set it. |
| `CAPTURE_PORT` | `3200` | Port of the app that `npm run media` starts to take pictures. |
| `SANDBOX_PORT` | `4010` | Port of the sandbox's page showing what reached the pretend accounts. |
| `SANDBOX_CLAUDE_DIR` | empty | When set, each request to the pretend Claude is written to a numbered folder here, and the answer is read from `answer.txt` beside it. |
| `SANDBOX_CLAUDE_TIMEOUT_MS` | `120000` | How long the pretend Claude waits for that file. |
