<p align="center">
  <img src="docs/media/banner.png" width="100%" alt="Liveryline. Every message drafted. Every decision yours. A white name board reads Dr. Priya Raghavan, Quote, Check the fare.">
</p>

# Liveryline

Liveryline turns a chauffeur company's bookings, overdue invoices and shift reports into priced drafts that a dispatcher approves or rejects before anything goes to a customer.

[How it works](#how-it-works) | [Try it](#try-it) | [Features](#features) | [User guide](docs/user-guide.md) | [Deploy](docs/deployment.md) | [Security](SECURITY.md) | [Contributing](CONTRIBUTING.md)

[![CI](https://github.com/zainkhan20078-spec/fleetbridge-ai-orchestration/actions/workflows/ci.yml/badge.svg)](https://github.com/zainkhan20078-spec/fleetbridge-ai-orchestration/actions/workflows/ci.yml)
![Node 22 or newer](https://img.shields.io/badge/node-22%20or%20newer-blue)
[![License: PolyForm Noncommercial 1.0.0](https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue)](LICENSE)

Liveryline was previously called FleetBridge. The repository keeps its old address.

<p align="center">
  <a href="docs/media/hero.mp4"><img src="docs/media/hero.gif" width="100%" alt="A sample quote request is delivered, its draft is opened and read, and it is approved."></a>
</p>

[Watch the same recording as MP4](docs/media/hero.mp4).

**Manual** for owners and office staff: [download the PDF](docs/manual/Liveryline-Manual.pdf) or [read it here](docs/manual/README.md).

## Try it

You need git and Node.js 22 or newer. You do not need a database or any API key.

```bash
git clone https://github.com/zainkhan20078-spec/fleetbridge-ai-orchestration.git liveryline
npm --prefix liveryline ci
npm --prefix liveryline run demo
```

Open <http://localhost:3000>. Then:

1. Under **Try a sample event**, choose **Deliver sample**.
2. Choose **Review drafts**.
3. Read the letter, then choose **Approve draft** or **Reject draft**.

Everything in the demo is sample data, and every delivery is simulated: nothing is sent to Claude, Gmail, Google Sheets or Slack. The data lives in an in-process database and disappears when you stop the demo.

The demo has no password and Next.js listens on all network interfaces. To keep it on your own computer, run `npm --prefix liveryline run demo -- -H 127.0.0.1`.

To try it as it behaves with real accounts, run `npm --prefix liveryline run sandbox`. Claude, Gmail, Google Sheets and Slack are replaced by stand-ins on your own computer; see [practising with pretend accounts](docs/connections.md#practise-with-pretend-accounts).

## How it works

```mermaid
flowchart LR
  A[Event from dispatch] --> B[Store and check]
  B --> C[Price the fare]
  C --> D[Write the draft]
  D --> E{Person decides}
  E --> F[Approved]
  E --> G[Rejected with a note]
```

Limo Anywhere, or a Zapier step in front of it, posts an event to the webhook. The event is stored before it is processed, so a repeat delivery is recognized and a failure can be replayed. Booking fares are worked out from a price table in the database, never by the model. Claude writes the draft, or a built-in template does when there is no API key or the call fails. A person then records a decision; the email itself is sent by hand from Gmail.

Invoice events skip the pricing step, and shift reports are stored for the daily audit. The [architecture notes](docs/architecture.md) cover all three paths.

## Features

| Feature | What it does | Guide |
| --- | --- | --- |
| Drafts | Lists quotes, booking requests and invoice reminders for approval or rejection. No letter is a booking confirmation | [Read, approve and reject](docs/user-guide.md#read-approve-and-reject-drafts) |
| Search and filters | Finds drafts by text and events by text, status or type | [Search and filters](docs/user-guide.md#search-and-filters) |
| Command menu | Opens pages, runs jobs and jumps to waiting drafts from the keyboard | [Command menu](docs/user-guide.md#command-menu-and-keyboard-keys) |
| Fare check | Compares dispatch's fare with the calculated fare and flags a difference over 5%. States no fare for an address it does not know | [Read, approve and reject](docs/user-guide.md#read-approve-and-reject-drafts) |
| Invoice reminders | Drafts a letter and a Slack alert for invoices more than 30 days past due, until they are marked paid | [Overdue invoices](docs/user-guide.md#overdue-invoices) |
| Cancellations and payments | Closes waiting letters when dispatch reports a trip cancelled or an invoice paid. Switch `Reservation.Cancelled` and `Invoice.Paid` on in the booking system or Zap | [Events and replay](docs/user-guide.md#events-and-replay) |
| Events and replay | Shows what arrived, what happened to it, and processes an event again | [Events and replay](docs/user-guide.md#events-and-replay) |
| Daily audit | Summarizes the last 24 hours as a Sheets row and a Slack message | [Workflows and daily audit](docs/user-guide.md#workflows-and-daily-audit) |
| Knowledge | Edits what Claude is told before it writes, with version history | [Knowledge](docs/user-guide.md#knowledge-and-restoring-a-version) |

### Approve or reject a draft

A rejection needs a note saying what has to change. Either decision is recorded with its time, and a draft can be decided once.

![A draft is rejected with a note, and the decision appears beside the letter.](docs/media/reject.gif)

### Command menu

Press Ctrl+K, or Cmd+K on a Mac.

![The command menu is opened from the keyboard, filtered by typing, and used to open a page.](docs/media/command-menu.gif)

### Daily audit

![The daily audit is run and its result appears in the audit history.](docs/media/daily-audit.gif)

## Design decisions

- **Drafts are never sent.** The [Gmail adapter](src/lib/integrations/google.ts) calls `drafts.create` and has no send call. The `gmail.compose` scope would permit sending, so this is a property of the code, not of the permission. [Decision record](docs/decisions/0001-drafts-are-never-sent.md).
- **The model does no arithmetic.** [Fares are calculated in code](src/lib/pricing.ts), and a model draft that states a dollar amount it was not given is rejected ([test](tests/unit/drafts.test.ts)). [Decision record](docs/decisions/0002-prices-are-calculated-outside-the-model.md).
- **A redelivery does not produce a second letter.** Events are unique on source and event id, and a failed one can be retried ([pipeline](src/lib/pipeline.ts), [test](tests/integration/pipeline.test.ts)). [Decision record](docs/decisions/0004-redelivery-and-idempotency.md).
- **Two reviewers cannot both decide.** The status check is part of the update itself ([code](src/lib/reviews.ts), [test](tests/integration/pipeline.test.ts)).
- **Production refuses to run open.** Without a console password or webhook and cron secrets, the affected routes answer 503 unless demo mode is on ([proxy](src/proxy.ts), [test](tests/unit/auth.test.ts)).
- **One shared login.** There are no user accounts. [Decision record](docs/decisions/0003-one-shared-login.md).

## Screens

<details>
<summary>Six screenshots, all with sample data</summary>

| Overview | Drafts |
| --- | --- |
| ![Overview with drafts waiting for a decision](docs/media/overview.png) | ![A quote draft beside its decision panel](docs/media/drafts.png) |
| **Operations** | **Events** |
| ![Bookings, invoices, shifts and messages](docs/media/operations.png) | ![Events with their status and outcome](docs/media/events.png) |
| **Workflows** | **Knowledge** |
| ![The three workflows and their recent runs](docs/media/workflows.png) | ![The knowledge document editor](docs/media/knowledge.png) |

</details>

## Run with your own Postgres

```bash
cp .env.example .env    # set DATABASE_URL
npm ci
npm run db:migrate
npm run dev
```

To connect Claude, Google and Slack, follow [connecting real accounts](docs/connections.md), then run `npm run check:connections`. It writes nothing unless you add `-- --send`.

In development the console is open unless you set `CONSOLE_PASSWORD`, and sample operations data is loaded unless you set `SEED_DEMO_DATA=false`. Do not point a development server with sample data at a database you care about. For production, follow the [deployment guide](docs/deployment.md).

## Docker

`Dockerfile` and `compose.yaml` run the app with its database. CI builds and checks them on Linux with [docker-smoke.sh](scripts/docker-smoke.sh). Set `POSTGRES_PASSWORD` and `CONSOLE_PASSWORD` in `.env`, then:

```bash
docker compose up --build
```

## Configuration

Every variable, its default and its effect are listed in [docs/configuration.md](docs/configuration.md). Endpoints are in [docs/api.md](docs/api.md).

## Testing

```bash
npm run check                      # type check, lint, unit and integration tests
npm run build
npx playwright install chromium    # once
npm run test:e2e                   # browser tests
```

The tests run against an in-process Postgres and make no calls to outside services. The browser tests start their own demo server, so stop any other one first.

## Project structure

```
src/app/          Console pages and API routes
src/components/   Interface components
src/db/           Drizzle schema and connection
src/lib/          Pipeline, pricing, workflows, Claude and delivery adapters
src/proxy.ts      Access rules
drizzle/          Database migrations
scripts/          Demo, sandbox, connection check, migration, start, media and manual
tests/            Unit, integration and browser tests
docs/             Guides and decision records
```

## Known limits

- Claude, Gmail, Google Sheets and Slack have not been tested with real accounts, only in simulated mode and against local stand-ins that follow their published rules.
- There is one shared password and no user accounts, so a decision cannot be attributed to a person.
- Approving records a decision. You send the email from Gmail, and a rejected draft stays in Gmail until you delete it.
- Letters state the calculated fare, not dispatch's quoted fare. A difference over 5% is flagged.
- It is built around one operator in Las Vegas, with US dollars and a short built-in list of local areas for distances.
- A payment is known only if your booking system sends `Invoice.Paid`. Otherwise you mark the invoice as paid by hand.

The [architecture notes](docs/architecture.md#limits) list the rest.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems as described in [SECURITY.md](SECURITY.md).

## License

- **Individuals:** free to use, change and share for personal, non-commercial purposes under the [PolyForm Noncommercial 1.0.0](LICENSE).
- **Businesses:** ask for permission or buy a commercial license before using it. See [business use](COMMERCIAL-LICENSE.md).
- **Font:** the bundled Overpass font is under the [SIL Open Font License 1.1](src/app/fonts/OFL.txt).
