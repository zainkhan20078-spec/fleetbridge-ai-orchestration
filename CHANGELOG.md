# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.0] - Unreleased

The project is renamed from FleetBridge to Liveryline. The repository moves to `zainkhan20078-spec/liveryline`, and the old address redirects. Upgrading from 0.1.0: follow [the steps](docs/deployment.md#upgrading-from-010) and read the lines marked **Breaking**.

### Added

- Approve or reject every email draft, with a note, recorded once. **Claude also noted** shows the writer's own remarks apart from the problems the app marks in amber.
- A redesigned console with a command menu, draft tabs and search, and event and run filters.
- Bookings can be cancelled and invoices paid, in full or in part, by `Reservation.Cancelled` and `Invoice.Paid` events. Switch them on in the booking system or Zap.
- **Mark as paid** on an invoice, which ends its reminders and closes one still waiting.
- **Draft new reminder** after a rejected or out-of-date one.
- **Already approved, now out of date** on the Overview, with warnings on the letters.
- **A connection needs attention** on the Overview, and **Problem** in the sidebar, when a connected service stops working.
- Payment instructions in reminders, from `PAYMENT_INSTRUCTIONS`.
- Version history and restore for knowledge documents.
- `npm run demo` with no keys, `npm run sandbox` with pretend accounts, and `npm run check:connections`.
- Docker setup, database migrations and automated tests.
- An operator's manual, as a PDF and on GitHub, and guides to connecting accounts.

### Fixed

- No fare is stated for an unrecognized address or for a distance the console does not know. The letter says the dispatch office will write with it, and the lists show **Fare to confirm**.
- No letter calls itself a confirmation.
- Draft warnings are listed one by one, and drafts needing a check are marked in the list.
- An invoice with nothing owed is not listed or chased as overdue.
- A due date is printed as the day given, not the day before, and a company name containing "&" is written as it is.
- A failed event names the fields at fault and no longer offers a replay that would fail again.
- A cancellation or payment that matches nothing is reported as such, and an older event no longer overwrites figures from a later one.
- Operations lists upcoming pickups first and shows only fares dispatch sent.
- A refused decision stays on screen with the note that was typed.
- The daily summary names what needs following up.
- A failed Slack alert keeps its reason on the run, and a failed run no longer reads as simulated when a service is connected.
- The retired default model `claude-sonnet-4-5` is replaced, a refused or cut-off answer is never used, and each failure says what to do.
- Bookings and invoices fit a phone screen.

### Changed

- **Breaking** for API readers: workflows are named `booking-letter`, `invoice-reminder` and `daily-audit`, in place of `A`, `B` and `C` in `module` and `module-a` and `module-b` in `routed` and `routing`. Run `npm run db:migrate`, which renames the stored values.
- The default model is `claude-sonnet-5-6`, with structured outputs. `CLAUDE_MAX_TOKENS` is a ceiling on each request, thinking included, with a default of 16000.
- The letter and the template share one arrival sentence, and final reminders ask for payment within five business days.
- The link to Gmail is **Open Gmail drafts**.
- Times without an offset are read in the operating time zone.
- "Las Vegas" alone is no longer read as the LAS airport.
- **Breaking:** event types must match a known name; other text containing "quote" or "reservation" is not accepted.
- **Breaking:** fares must be plain numbers, pickup must include a time, and email fields must be a single address.
- **Breaking:** `webhook_id`, `zap_id`, reservation ids and a flat body's `id` no longer count as delivery ids. An event first received before the upgrade and redelivered after it may be processed again.
- **Breaking:** `npm start` runs the standalone build.
- `LIMO_ANYWHERE_API_BASE_URL` and `LIMO_ANYWHERE_API_KEY`, which nothing used, are removed.

### Security

- A shared console login, with sign-out and throttling of failed sign-ins.
- **Breaking:** in production, `CONSOLE_PASSWORD`, `LIMO_ANYWHERE_WEBHOOK_SECRET` and `CRON_SECRET` are required unless `DEMO_MODE=true`; the affected routes answer 503 without them.
- **Breaking:** cron routes accept the secret in a header only, not in `?secret=`.
- **Breaking:** the console can no longer be written to from another origin.
- **Breaking:** sample data and sample events are off in production unless demo mode is on.

## [0.1.0]

First version, as FleetBridge.
