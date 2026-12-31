# Architecture

For developers and reviewers who want to know how Liveryline is built, how it fails and where it stops.

- [Components](#components)
- [Data flow](#data-flow)
- [Data model](#data-model)
- [Design decisions](#design-decisions)
- [Failure handling](#failure-handling)
- [Limits](#limits)

## Components

One Next.js application and one Postgres database. Bookings, invoices and shifts pass through the same stations.

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="media/architecture-phone-dark.png">
  <source media="(max-width: 600px)" srcset="media/architecture-phone-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="media/architecture-dark.png">
  <img src="media/architecture-light.png" width="100%" alt="Three lines through the same stations. Each passes the webhook, where the signature is checked, and Postgres, where the event is stored once. A booking is priced from the price table, an invoice is checked for being over 30 days past due, and a shift is kept for the daily audit. Claude writes, or a template if it cannot. A booking becomes a Gmail draft, an invoice a Gmail draft and a Slack alert, both waiting for you to decide. Shifts end in the daily audit, a Sheets row and a Slack summary.">
</picture>

| Component | Code | Job |
| --- | --- | --- |
| Access rules | [proxy.ts](../src/proxy.ts), [src/lib/auth](../src/lib/auth) | Session, origin and fail-closed checks |
| Console and API | [src/app](../src/app) | Pages and route handlers |
| Events | [src/lib/events](../src/lib/events) | Verify, store once, validate, route |
| Pricing | [pricing.ts](../src/lib/bookings/pricing.ts) | Fare from the price table |
| Workflows | [bookings/letter](../src/lib/bookings/letter), [invoices/reminder](../src/lib/invoices/reminder), [audit](../src/lib/audit) | Booking letters, invoice reminders and the daily audit, each with its prompt, schema and template |
| Writing | [src/lib/claude](../src/lib/claude) | Claude client and what every prompt shares |
| Delivery | [src/lib/integrations](../src/lib/integrations) | Gmail drafts, Sheets rows, Slack webhooks |
| Review | [reviews.ts](../src/lib/drafts/reviews.ts) | Records approve or reject |
| Payment | [payments.ts](../src/lib/invoices/payments.ts) | Marks an invoice resolved, from the console or `Invoice.Paid`, which ends reminders |

## Data flow

**Booking** (`Quote.Requested`, `Reservation.Created`): verify signature, store the event, validate, calculate the fare, ask Claude for a letter, check the amounts in it, create a Gmail draft, record it as waiting for review. If either address is not recognized, or the distance between them is unknown, the letter states no fare. No letter is a confirmation.

**Cancellation** (`Reservation.Cancelled`): mark every booking with that reference cancelled and close its waiting letter.

**Payment** (`Invoice.Paid`): mark the invoice resolved and close its waiting reminder, as the console button does. If a balance is still owed, record it instead and leave the invoice open. An older payment or past-due event never overwrites a later one.

**Invoice** (`Invoice.PastDue`): store and validate, update the invoice, and if it is past the threshold and not already claimed, write a reminder, create a draft and post a Slack alert. The overdue check does the same for stored invoices, skipping any with nothing owed. A person can draft a new reminder after rejecting one; it replaces any reminder still waiting.

**Shift** (`Shift.Completed`): store and validate, save the shift. The daily audit reads it later.

**Audit**: collect the last 24 hours of messages and shifts, compute the totals in the database, ask Claude to grade and summarize, replace any figures in the answer with the computed ones, write a Sheets row and a Slack summary.

Everything runs inside the request that triggered it. There is no queue or background worker.

## Data model

The main tables. The columns shown are a selection; [schema.ts](../src/db/schema.ts) is complete. The links are by value: the database declares no foreign keys.

| Table | Columns shown | Linked by |
| --- | --- | --- |
| `webhook_events` | id, source, event_id, status, payload | |
| `reservations` | event_id, passenger_name, quoted_fare, calculated_fare | `event_id`, at most one for an event |
| `workflow_runs` | module (`booking-letter`, `invoice-reminder` or `daily-audit`), status, mode | `event_id`, any number for an event |
| `artifacts` | kind, review_status, review_note, reviewed_at | `run_id`, any number for a run |
| `invoices` | external_id, days_past_due, status | |
| `shifts` | external_id, total_revenue | |
| `knowledge_documents` | slug, version, xml_content | |
| `knowledge_revisions` | slug, version, xml_content | `slug`, any number for a document |

`webhook_events` is unique on source and event id; `invoices` and `shifts` on their external id; `knowledge_revisions` on slug and version. Also present: `pricing_rules`, `communication_logs` and `dispatch_audits`.

## Design decisions

- **Drafts are never sent.** The [Gmail adapter](../src/lib/integrations/google/gmail.ts) creates drafts and has no send call. The `gmail.compose` scope would permit sending, so this is a property of the code, not of the permission ([record](decisions/0001-drafts-are-never-sent.md)).
- **The model does no arithmetic.** [Fares are calculated in code](../src/lib/bookings/pricing.ts), and a model draft that states a dollar amount it was not given is rejected ([record](decisions/0002-prices-are-calculated-outside-the-model.md)).
- **The same event never writes two letters.** Events are [unique on source and event id](../src/lib/events/claim.ts), and a failed one can be retried ([record](decisions/0004-redelivery-and-idempotency.md)).
- **Two reviewers cannot both decide.** The status check is [part of the update](../src/lib/drafts/reviews.ts).
- **Production refuses to run open.** Without a console password or webhook and cron secrets, the affected routes answer 503 unless demo mode is on ([proxy](../src/proxy.ts)).
- **One shared login.** There are no user accounts ([record](decisions/0003-one-shared-login.md)).

## Failure handling

| Failure | What happens |
| --- | --- |
| Bad or missing signature | 401, nothing stored |
| Payload fails validation | Stored as failed with the field problems, 422, not reprocessed on redelivery or offered for replay |
| Processing throws | Stored as failed, 500, reprocessed on redelivery |
| Process dies mid-event | The event stays `received`; a redelivery after 5 minutes takes it over |
| Claude unreachable or returns an unusable draft | Timeout and backoff, then the template; the run is marked degraded |
| Gmail or Sheets call fails | The run and event are marked failed |
| Slack alert fails on an invoice reminder | The draft is kept and the run succeeds, noting the failure |
| Slack fails during the audit | The run is marked failed; a Sheets row already written stays |
| Two reviewers act at once | One wins; the other gets 409 |
| Two events for the same overdue invoice | The invoice is claimed first, so one letter is drafted |

See the [redelivery rules](api.md#redelivery-rules) and [decision 0004](decisions/0004-redelivery-and-idempotency.md).

## Limits

These matter most when deciding whether to use it.

- Claude, Gmail, Google Sheets and Slack have not been tested with real accounts, only in simulated mode and against local stand-ins that follow their published rules.
- There is one shared password and no user accounts, so a decision cannot be attributed to a person.
- Approving records a decision. You send the email from Gmail, and a rejected draft stays in Gmail until you delete it.
- Letters state the calculated fare, not dispatch's quoted fare. A difference over 5% is flagged.
- It is built around one operator in Las Vegas, with US dollars and a short built-in list of local areas for distances.
- A payment is known only if your booking system sends `Invoice.Paid`. Otherwise you mark the invoice as paid by hand.

The rest:


- Sign-in throttling is counted per process. Signing out cannot revoke a cookie that was copied.
- Drafts cannot be edited or rewritten in the console.
- Days past due change only when a new invoice event arrives. A paid mark cannot be undone in the console.
- No endpoint takes in customer emails or call transcripts. Outside the demo, the daily audit has none to review.
- Prices have no editor; they are rows in the `pricing_rules` table.
- Without an API key the template writes the drafts and does not read the knowledge documents.
- The demo database has one connection and its data disappears when it stops.
