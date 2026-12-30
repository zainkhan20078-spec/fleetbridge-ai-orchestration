# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.0] - Unreleased

The project is renamed from FleetBridge to Liveryline. The repository keeps its address.

### Added

- Approve or reject for every email draft, with a note, recorded once.
- Shared console login, sign-out and sign-in throttling.
- `npm run demo`: the app on an in-process database with no keys.
- Database migrations and `npm run db:migrate`.
- Mark an invoice as paid, which ends its reminders and closes one still waiting.
- Command menu, draft tabs and search, event and run filters.
- Version history and restore for knowledge documents.
- `/api/artifacts/:id/review`, `/api/auth/*`, `/api/actions/*`, `/api/invoices/:id/paid` and `/api/knowledge/revisions`.
- Unit, integration and browser tests, Dockerfile and Compose file (the Docker files have not been run).

- `Reservation.Cancelled` and `Invoice.Paid` events. Switch them on in the booking system or Zap.
- `PAYMENT_INSTRUCTIONS`, written in invoice reminders.
- **Draft new reminder** after a rejected or outdated one.
- **Already approved, now out of date** on the Overview, and warnings on the letters.
- Part payments from `Invoice.Paid`.

### Fixed

- A fare is no longer stated for an unrecognized address or for a distance the console does not know.
- No letter calls itself a confirmation.
- An invoice with nothing owed is not listed or chased as overdue.
- A failed event names the fields at fault and no longer offers a replay that would fail again.
- A cancellation or payment that matches nothing is reported as such.
- An older event no longer overwrites figures from a later one.
- Operations lists upcoming pickups first and shows only fares dispatch sent.
- A refused decision stays on screen with the note that was typed.
- The daily summary names the anomalies.
- A letter with no fare shows **Fare to confirm**, not an amount.
- Draft warnings are listed one by one, and drafts needing a check are marked in the list.
- Bookings and invoices fit a phone screen.

### Changed

- Redesigned console.
- **Breaking:** in production, `CONSOLE_PASSWORD`, `LIMO_ANYWHERE_WEBHOOK_SECRET` and `CRON_SECRET` are required unless `DEMO_MODE=true`; the affected routes answer 503 without them.
- **Breaking:** cron routes accept the secret in a header only, not in `?secret=`.
- **Breaking:** the console can no longer be written to from another origin.
- **Breaking:** sample operations data and sample events are off in production unless demo mode is on.
- **Breaking:** event types must match a known name; other text containing "quote" or "reservation" is no longer accepted.
- **Breaking:** fares must be plain numbers, pickup must include a time, and email fields must be a single address.
- **Breaking:** `webhook_id`, `zap_id`, reservation ids and a flat body's `id` no longer count as delivery ids. An event first received before the upgrade and redelivered after it may be processed again.
- **Breaking:** `npm start` runs the standalone build.
- Times without an offset are read in the operating time zone.
- Airport detection no longer treats "Las Vegas" as the LAS airport code.
- `CLAUDE_MAX_TOKENS` is a ceiling on each request, with a default of 2000.

### Removed

- `LIMO_ANYWHERE_API_BASE_URL` and `LIMO_ANYWHERE_API_KEY`, which nothing used.

### Upgrading

See [Upgrading from 0.1.0](docs/deployment.md#upgrading-from-010).

## [0.1.0]

First version, as FleetBridge.
