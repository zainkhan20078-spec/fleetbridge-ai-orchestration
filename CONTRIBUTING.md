# Contributing

Bug reports and ideas are welcome through [issues](https://github.com/zainkhan20078-spec/fleetbridge-ai-orchestration/issues). For security problems, see [SECURITY.md](SECURITY.md) instead.

## Before writing code

The project is under a [noncommercial license](LICENSE) and business use is [licensed separately](COMMERCIAL-LICENSE.md). Open an issue before sending a pull request, so that the change and the terms of your contribution can be agreed with the copyright holder.

## Setup

You need Node.js 22 or newer.

```bash
npm ci
npm run demo
```

The demo needs no database or keys.

## With your own Postgres

```bash
cp .env.example .env    # set DATABASE_URL
npm ci
npm run db:migrate
npm run dev
```

In development the console is open unless you set `CONSOLE_PASSWORD`, and sample operations data is loaded unless you set `SEED_DEMO_DATA=false`. Do not point a development server with sample data at a database you care about. To connect real services, follow [connecting accounts](docs/connections.md); `npm run check:connections` writes nothing unless you add `-- --send`. Every variable is listed in [configuration](docs/configuration.md).

## Project structure

```
src/app/          Console pages and API routes
src/components/   Interface components
src/db/           Drizzle schema and connection
src/lib/          The work itself, by subject (below)
src/proxy.ts      Access rules
drizzle/          Database migrations
scripts/          Demo and sandbox, operations, media and manual
tests/            Unit, integration and browser tests
docs/             Guides and decision records
```

## Where things are

In `src/lib`:

- `audit/`: the daily audit, from its prompt to the Sheets row and Slack summary.
- `auth/`: the password, the session cookie and sign-in throttling.
- `bookings/`: addresses, fares, cancellations and, in `letter/`, the booking letter.
- `claude/`: the Claude client, its errors and what every prompt shares.
- `demo/`: sample events and sample data.
- `drafts/`: stored drafts, their checks and the decision on them.
- `events/`: the webhook, from signature to what each event type does.
- `integrations/`: Gmail, Google Sheets and Slack.
- `invoices/`: balances, payments and, in `reminder/`, the reminder letter.
- `knowledge/`: the documents Claude is told before it writes.
- `workflows/`: run records, workflow names and connection problems.

## Checks

```bash
npm run check      # type check, lint, unit and integration tests
npm run build
npx playwright install chromium   # once
npm run test:e2e                  # browser tests
```

The tests run against an in-process Postgres and make no calls to outside services. Stop a running demo or dev server before the browser tests and the build.

`Dockerfile` and `compose.yaml` run the app with its database, and CI checks them on Linux with [docker-smoke.sh](scripts/docker-smoke.sh).

## Guidelines

- Add a test for a change in behavior. Do not weaken one to make it pass.
- After changing `src/db/schema.ts`, run `npm run db:generate` and commit the new file in `drizzle/`.
- Comments say why, not what.
- Do not claim in interface text or documentation what the code does not do. Simulated results stay labelled.
- Update the documentation and [CHANGELOG.md](CHANGELOG.md) with the change.
- Never commit secrets or real customer data.

## Commit messages

```
type(area): what changed, in the imperative
```

`type` is `feat`, `fix`, `refactor`, `docs`, `test`, `build` or `ci`.
The body says why, what the owner notices and how it was checked.

## Screenshots and recordings

With ffmpeg on your path, `npm run media` rebuilds everything in `docs/media/` from the running app, using port 3200. `npm run media -- pictures` rebuilds only the front page and architecture pictures, without ffmpeg. Stop any other demo or dev server first. The layouts are the HTML files in [scripts/media](scripts/media).

Then run `npm run manual`, which puts the new screenshots into the PDF. `docs/media/social-preview.png` is uploaded by hand in the repository settings on GitHub.

The bundled Overpass font is under the [SIL Open Font License 1.1](src/app/fonts/OFL.txt).
