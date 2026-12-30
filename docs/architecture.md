# Architecture

- [Components](#components)
- [Data flow](#data-flow)
- [Data model](#data-model)
- [Failure handling](#failure-handling)
- [Limits](#limits)

## Components

One Next.js application and one Postgres database.

| Component | Code | Job |
| --- | --- | --- |
| Access rules | [proxy.ts](../src/proxy.ts), [auth.ts](../src/lib/auth.ts) | Session, origin and fail-closed checks |
| Console and API | [src/app](../src/app) | Pages and route handlers |
| Pipeline | [pipeline.ts](../src/lib/pipeline.ts), [events.ts](../src/lib/events.ts) | Verify, store once, validate, route |
| Pricing | [pricing.ts](../src/lib/pricing.ts) | Fare from the price table |
| Workflows | [src/lib/workflows](../src/lib/workflows) | Booking letters (module A), invoice reminders (B), daily audit (C) |
| Writing | [src/lib/claude](../src/lib/claude) | Prompts, Claude client and templates |
| Delivery | [src/lib/integrations](../src/lib/integrations) | Gmail drafts, Sheets rows, Slack webhooks |
| Review | [reviews.ts](../src/lib/reviews.ts) | Records approve or reject |
| Payment | [invoices.ts](../src/lib/invoices.ts) | Marks an invoice resolved, from the console or `Invoice.Paid`, which ends reminders |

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

```mermaid
erDiagram
  webhook_events ||--o| reservations : "event_id"
  webhook_events ||--o{ workflow_runs : "event_id"
  workflow_runs ||--o{ artifacts : "run_id"
  knowledge_documents ||--o{ knowledge_revisions : "slug"
  webhook_events {
    uuid id
    text source
    text event_id
    text status
    jsonb payload
  }
  reservations {
    text event_id
    text passenger_name
    numeric quoted_fare
    numeric calculated_fare
  }
  workflow_runs {
    text module
    text status
    text mode
  }
  artifacts {
    text kind
    text review_status
    text review_note
    timestamptz reviewed_at
  }
  invoices {
    text external_id
    int days_past_due
    text status
  }
  shifts {
    text external_id
    numeric total_revenue
  }
  knowledge_documents {
    text slug
    int version
    text xml_content
  }
  knowledge_revisions {
    text slug
    int version
    text xml_content
  }
```

`webhook_events` is unique on source and event id; `invoices` and `shifts` on their external id; `knowledge_revisions` on slug and version. Also present: `pricing_rules`, `communication_logs` and `dispatch_audits`.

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

The [README](../README.md#known-limits) lists the limits that matter when deciding whether to use it. These are the rest.

- Sign-in throttling is counted per process. Signing out cannot revoke a cookie that was copied.
- Drafts cannot be edited or rewritten in the console.
- Days past due change only when a new invoice event arrives. A paid mark cannot be undone in the console.
- No endpoint takes in customer emails or call transcripts. Outside the demo, the daily audit has none to review.
- Prices have no editor; they are rows in the `pricing_rules` table.
- Without an API key the template writes the drafts and does not read the knowledge documents.
- The demo database has one connection and its data disappears when it stops.
