# FleetBridge

**Event-driven AI orchestration for chauffeured-transportation dispatch.** FleetBridge takes booking, invoice and shift events from Limo Anywhere, prices them with fixed rules, has Claude write the message, and leaves a draft for a person to approve.

[![CI](https://github.com/zainkhan20078-spec/fleetbridge-ai-orchestration/actions/workflows/ci.yml/badge.svg)](https://github.com/zainkhan20078-spec/fleetbridge-ai-orchestration/actions/workflows/ci.yml)

Built with Next.js 16, TypeScript, PostgreSQL and Claude.

<p align="center">
  <a href="docs/media/demo.mp4"><img src="docs/media/demo.gif" width="900" alt="Captioned walkthrough of FleetBridge: a booking request and an overdue invoice are turned into drafts, the day is summarised, and each message waits in the outbox for approval"></a>
</p>
<p align="center"><sub>21-second walkthrough. <a href="docs/media/demo.mp4">Watch it in full quality (MP4)</a>.</sub></p>

> The demo runs with no third-party credentials. Customers, invoices and drivers are sample data, and every delivery is labelled **simulated**.

## What it does

| Module | Trigger | Result |
| --- | --- | --- |
| **A. Quote drafting** | New quote or reservation | Itemized confirmation letter saved as a Gmail draft |
| **B. Receivables escalation** | Invoice more than 30 days past due | Reminder draft plus a Slack alert |
| **C. Daily audit** | Schedule or button | Google Sheets row plus a Slack summary |

## Design decisions

- **Drafts only.** The Gmail adapter can create drafts and has no code path that sends mail.
- **The model never does arithmetic.** Fares come from a deterministic pricing engine. A dispatch fare more than 5% off is flagged for review.
- **Safe to retry.** Events are deduplicated on source and event ID, stored before processing, and replayable.
- **Works without the model.** If Claude is unavailable or returns invalid JSON, a deterministic composer takes over and the run is labelled.
- **Signed webhooks.** HMAC-SHA256 signatures are checked against the raw request body when a secret is set.

## Screenshots

| Operations ledger | Drafts and outbox |
| --- | --- |
| ![Operations ledger](docs/media/operations.png) | ![Drafts and outbox](docs/media/drafts-outbox.png) |
| **Workflow registry** | **Event stream** |
| ![Workflow registry](docs/media/workflows.png) | ![Event stream](docs/media/event-stream.png) |
| **Knowledge base** | **Architecture** |
| ![Knowledge base](docs/media/knowledge-base.png) | ![Architecture](docs/media/architecture.png) |

## Run it locally

You need Node.js 22 or newer and a PostgreSQL database.

```bash
git clone https://github.com/zainkhan20078-spec/fleetbridge-ai-orchestration.git
cd fleetbridge-ai-orchestration
npm install
cp .env.example .env      # set DATABASE_URL to your database
npm run db:push           # create the tables
npm run dev               # http://localhost:3000
```

Open the console and use **Demo delivery** to send a sample event. Sample data is seeded on first load. Add Anthropic, Google or Slack credentials to `.env` to switch those integrations from simulated to live.

## Project structure

```
src/
├── app/            Console pages and API route handlers
├── components/     Shared UI
├── db/             Drizzle schema and connection
└── lib/
    ├── claude/         Client, prompts and deterministic fallbacks
    ├── integrations/   Gmail, Sheets and Slack adapters
    ├── workflows/      Modules A, B and C
    ├── pipeline.ts     Verify, deduplicate, validate, route
    └── pricing.ts      Pricing engine
docs/REFERENCE.md   Event contracts, endpoints, scheduling and Google setup
```

## Before you deploy

The console and its API have **no user login**. Without a secret, the webhook and cron routes also accept unsigned requests. Put the app behind authentication and set `LIMO_ANYWHERE_WEBHOOK_SECRET` and `CRON_SECRET` before exposing it to the internet.

## License

- **Individuals:** free to use, change and share for personal, non-commercial purposes under the [PolyForm Noncommercial 1.0.0](LICENSE).
- **Businesses:** ask for permission or buy a commercial license before using it. See [business use](COMMERCIAL-LICENSE.md).
