# API

For developers who call Liveryline or send it events.

- [Access](#access)
- [Signing a webhook](#signing-a-webhook)
- [Redelivery rules](#redelivery-rules)
- [Webhook](#webhook)
- [Scheduled jobs](#scheduled-jobs)
- [Session](#session)
- [Drafts and messages](#drafts-and-messages)
- [Events](#events)
- [Workflows](#workflows)
- [Knowledge](#knowledge)
- [Pricing](#pricing)
- [Samples](#samples)
- [Metrics and health](#metrics-and-health)

The example responses come from the demo, so their data is sample data. Long arrays and text are shortened and marked `...`. Examples use `http://localhost:3000`.

## Access

| Routes | Needs |
| --- | --- |
| `/api/webhooks/limo-anywhere` | A signature, when a secret is set |
| `/api/cron/*` | `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret`, when a secret is set |
| `/api/auth/*`, `/api/health` | Nothing |
| Everything else | A session cookie, when `CONSOLE_PASSWORD` is set |

Without a session these answer 401 `unauthorized`. In production without a password they answer 503 `not_configured`. A `POST` or `PUT` with an `Origin` from another site is answered 403 `cross_origin`; the webhook and cron routes are exempt.

Errors have the form `{ "ok": false, "error": "<code>", "message": "<text>" }`, except where noted.

To call a protected route from a script, sign in once and keep the cookie:

```bash
curl -c cookies.txt -H "Content-Type: application/json" \
  -d '{"password":"'"$CONSOLE_PASSWORD"'"}' http://localhost:3000/api/auth/login
curl -b cookies.txt http://localhost:3000/api/metrics
```

## Signing a webhook

Compute HMAC-SHA256 of the exact bytes you send, keyed with `LIMO_ANYWHERE_WEBHOOK_SECRET`, as hexadecimal. Send it in `x-limo-anywhere-signature`, `x-webhook-signature`, `x-signature` or `x-hub-signature-256`, with or without a `sha256=` prefix.

```bash
BODY='{"event_type":"Shift.Completed","event_id":"evt-1001","payload":{"driver_id":"DRV-9","trips_completed":4,"total_revenue":612.5}}'
SIGNATURE=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$LIMO_ANYWHERE_WEBHOOK_SECRET" | sed 's/^.* //')
curl -X POST http://localhost:3000/api/webhooks/limo-anywhere \
  -H "Content-Type: application/json" \
  -H "x-limo-anywhere-signature: sha256=$SIGNATURE" \
  --data-binary "$BODY"
```

The same in Node:

```js
import { createHmac } from "node:crypto";

const body = JSON.stringify(event);
const signature = createHmac("sha256", process.env.LIMO_ANYWHERE_WEBHOOK_SECRET).update(body).digest("hex");
await fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-limo-anywhere-signature": signature },
  body,
});
```

## Redelivery rules

- The delivery id is `event_id` or `delivery_id`, in the envelope or the payload. In a Zapier envelope with a nested payload, the envelope's `id` also counts.
- Without one, the id is a SHA-256 digest of the body (ignoring `zap_meta`), so only an identical body is recognized.
- A repeat of a processed event: 200 with `"duplicate": true`, nothing happens.
- A repeat of an event that failed while processing, or has been in progress for more than 5 minutes: processed again.
- A repeat of an event that failed validation: 200 duplicate. Send a corrected event with a new id.

## Webhook

### POST /api/webhooks/limo-anywhere

The body is a JSON object with a type and the fields, either flat or nested under `payload`, `data`, `record`, `object` or `body`. The type is read from `event_type`, `eventType`, `event`, `type`, `event_name` or `webhook_event`, and must name one of:

| Type | Required fields |
| --- | --- |
| `Quote.Requested`, `Reservation.Created` | `passenger_name`, `pickup_datetime` (with a time), `pickup_location`, `dropoff_location`, `vehicle_type_requested` |
| `Invoice.PastDue` | `billing_contact_email`, `corporate_name`, `invoice_number`, `balance_due`, `days_past_due` |
| `Shift.Completed` | `driver_id`, `trips_completed`, `total_revenue` |
| `Reservation.Cancelled` | `reservation_id` |
| `Invoice.Paid` | `invoice_id` or `invoice_number` |

`Reservation.Cancelled` and `Invoice.Paid` arrive only if they are switched on in the booking system or Zap.

- `Reservation.Cancelled` (also spelled `canceled`, `cancelled` or `cancel`) marks every booking with that reference cancelled and closes its waiting letter. If a letter was already approved, the summary says the customer may need to be told. A booking that later arrives with the same reference is drafted and marked for checking. `routed` is `booking-cancelled`.
- `Invoice.Paid` (also `InvoicePaid`, `PaidInvoice`, `InvoicePaymentReceived`) does what **Mark as paid** does, and `routed` is `invoice-paid`. With a `balance_due` above zero it is a part payment: the balance is set to that figure, the status is unchanged and `routed` is `invoice-part-paid`. An invoice already paid is left as it is.

Both answer 202 when no booking or invoice has the reference, with `routed` set to `no-match`. Redelivery and replay are safe: an older event does not overwrite figures from one received later.

PascalCase names such as `PassengerName` and `PickupAddress` are also accepted; [normalize.ts](../src/lib/events/normalize.ts) lists them all. The limit is 512 KB.

Response 202 to the signed example above, on a server with no secret set (`signature` is `verified` when one is):

```json
{
  "ok": true,
  "eventId": "evt-1001",
  "eventRowId": "b568b3da-a4bd-4c39-b2f2-abb54c1c77f0",
  "eventType": "Shift.Completed",
  "transport": "native",
  "signature": "unverified",
  "routed": "shift-ingest",
  "summary": "Shift for driver DRV-9 ingested (4 trips). It will feed the next daily audit."
}
```

| Status | Meaning |
| --- | --- |
| 202 | Stored and processed |
| 200 | Duplicate |
| 400 | `empty_body`, `invalid_json` or `invalid_envelope` |
| 401 | `invalid_signature` |
| 413 | `payload_too_large` |
| 422 | `unsupported_event` (not stored) or `validation_error` (stored as failed, with `issues`; the event's `error` lists them) |
| 500 | `processing_error`; stored, and a redelivery retries it |
| 503 | `not_configured` |

A validation failure:

Response 422:

```json
{
  "ok": false,
  "eventId": "evt-1002",
  "eventRowId": "018f9e00-23ee-4e8e-9d37-c60b343aa79d",
  "eventType": "Quote.Requested",
  "error": "validation_error",
  "message": "Event payload failed validation.",
  "issues": [
    {
      "path": "pickup_datetime",
      "message": "Must include a pickup time."
    }
  ]
}
```

### GET /api/webhooks/limo-anywhere

Describes the endpoint. It is public.

Response 200:

```json
{
  "ok": true,
  "endpoint": "/api/webhooks/limo-anywhere",
  "method": "POST",
  "supportedEvents": [
    "Reservation.Created",
    "..."
  ],
  "transports": [
    "native",
    "..."
  ],
  "signature": "No LIMO_ANYWHERE_WEBHOOK_SECRET configured; signatures are recorded as unverified.",
  "idempotency": "Unique constraint on (source, event_id). Re-deliveries return 200 with...",
  "routing": {
    "Quote.Requested": "Booking letters",
    "Reservation.Created": "Booking letters",
    "Invoice.PastDue": "Invoice reminders, once more than 30 days past due",
    "Shift.Completed": "Recorded for the next Daily audit"
  }
}
```

## Scheduled jobs

### GET or POST /api/cron/ar-escalation

Drafts reminders for up to ten invoices past the threshold that are not escalated or resolved and have a balance above zero.

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/ar-escalation
```

Response 200:

```json
{
  "ok": true,
  "job": "ar-escalation",
  "thresholdDays": 30,
  "scanned": 2,
  "escalated": 2,
  "results": [
    {
      "invoiceNumber": "PSS-2026-0318",
      "corporateName": "Canyon Ridge Partners",
      "status": "succeeded",
      "runId": "d15ddfd9-d662-4569-8e8e-eec814312605",
      "summary": "AR reminder drafted for Canyon Ridge Partners (final): $3,175.75, 83 days past due"
    },
    "..."
  ]
}
```

### GET or POST /api/cron/daily-audit

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/daily-audit
```

Response 200:

```json
{
  "ok": true,
  "job": "daily-audit",
  "runId": "5aa1644c-921e-48e9-9f68-9af6110f9f03",
  "mode": "simulated",
  "summary": "Daily audit complete: 38 trips, $7,723.50, tone 4.2/5, 6 anomalies",
  "kpis": {
    "total_trips": 38,
    "revenue_estimate": 7723.5,
    "inquiries": 6,
    "drafts_created": 7
  },
  "anomalies": [
    {
      "severity": "elevated",
      "category": "Chauffeur incident",
      "detail": "A. Delgado: Late arrival: I-15 closure; Guest left folio in vehicle",
      "recommended_action": "Confirm the incident report is filed and the guest has been contacted."
    },
    "..."
  ],
  "batch": {
    "inquiries": 4,
    "transcripts": 2,
    "shifts": 5
  }
}
```

### POST /api/actions/ar-sweep and /api/actions/daily-audit

The same two jobs for the console, authorized by the session instead of the cron secret. The responses are the same, and their runs are recorded as `manual` instead of `cron`.

## Session

### POST /api/auth/login

`{ "password": "...", "next": "/outbox" }`. `next` is optional and is only returned if it is a path on this site.

Response 200, with a `Set-Cookie` header for `liveryline_session` (HttpOnly, SameSite=Lax, 12 hours):

```json
{
  "ok": true,
  "next": "/outbox"
}
```

A wrong password is 401 `invalid_credentials`. Too many failures is 429 `too_many_attempts` with `Retry-After`. When no password is set the route answers `ok` without a cookie.

### POST /api/auth/logout

Clears the cookie.

Response 200:

```json
{
  "ok": true
}
```

## Drafts and messages

### GET /api/artifacts

Gmail drafts, Slack messages and Sheets rows, newest first. (The console's **Waiting** tab shows oldest first.) Query: `kind` (`gmail_draft`, `slack_message`, `sheets_row`), `reviewStatus` (`pending`, `approved`, `rejected`, `not_required`), `q` (text in title, body, target or reference), `limit` (default 60, 1 to 200).

```bash
curl "http://localhost:3000/api/artifacts?reviewStatus=pending&limit=1"
```

Response 200:

```json
{
  "ok": true,
  "count": 1,
  "artifacts": [
    {
      "id": "474a3190-62fe-4d93-97a1-c864849ad596",
      "runId": "9c3e6f2b-d4d2-473b-b805-c6b0e8bdf497",
      "kind": "gmail_draft",
      "provider": "google",
      "target": "gmail:drafts",
      "title": "Your Quote: Chauffeured Service, Dec 30, 2026",
      "body": "Dear Mr. Whitcombe,\n\nThank you for your inquiry. Personal Sedan Servic...",
      "reference": "sim-gmail-draft-my9e6dn3",
      "url": null,
      "mode": "simulated",
      "metadata": {
        "model": "deterministic-composer",
        "total": 135.6,
        "module": "booking-letter",
        "retries": 0,
        "quotable": true,
        "guardrail": "match",
        "latencyMs": 0,
        "passenger": "Mr. Marcus Whitcombe",
        "eventType": "Quote.Requested",
        "recipient": "m.whitcombe@meridiancapital.example",
        "riskFlags": [
          "Corporate account CORP-1041 terms apply."
        ],
        "claudeMode": "simulated",
        "inputTokens": 0,
        "variancePct": 0,
        "dispatchFare": 135.6,
        "internalNote": "Corporate account CORP-1041 terms apply.",
        "outputTokens": 0,
        "reviewReason": null,
        "reviewReasons": [],
        "providerEventId": "evt_quote_my9e6dm52wirsr",
        "reservationRowId": "df26432f-a0c4-4cf7-a4bf-a42c392d0b9a"
      },
      "reviewStatus": "pending",
      "reviewNote": null,
      "reviewedBy": null,
      "reviewedAt": null,
      "createdAt": "2026-12-30T00:23:37.360Z"
    }
  ]
}
```

### POST /api/artifacts/:id/review

`{ "decision": "approved" | "rejected", "note": "..." }`. A rejection needs a note; a note is at most 500 characters. Nothing is sent.

```bash
curl -X POST -H "Content-Type: application/json" \
  -d '{"decision":"rejected","note":"Confirm the fare with the client first."}' \
  http://localhost:3000/api/artifacts/<id>/review
```

Response 200:

```json
{
  "ok": true,
  "artifact": {
    "id": "474a3190-62fe-4d93-97a1-c864849ad596",
    "runId": "9c3e6f2b-d4d2-473b-b805-c6b0e8bdf497",
    "kind": "gmail_draft",
    "provider": "google",
    "target": "gmail:drafts",
    "title": "Your Quote: Chauffeured Service, Dec 30, 2026",
    "body": "Dear Mr. Whitcombe,\n\nThank you for your inquiry. Personal Sedan Servic...",
    "reference": "sim-gmail-draft-my9e6dn3",
    "url": null,
    "mode": "simulated",
    "metadata": {
      "model": "deterministic-composer",
      "total": 135.6,
      "module": "booking-letter",
      "retries": 0,
      "quotable": true,
      "guardrail": "match",
      "latencyMs": 0,
      "passenger": "Mr. Marcus Whitcombe",
      "eventType": "Quote.Requested",
      "recipient": "m.whitcombe@meridiancapital.example",
      "riskFlags": [
        "Corporate account CORP-1041 terms apply."
      ],
      "claudeMode": "simulated",
      "inputTokens": 0,
      "variancePct": 0,
      "dispatchFare": 135.6,
      "internalNote": "Corporate account CORP-1041 terms apply.",
      "outputTokens": 0,
      "reviewReason": null,
      "reviewReasons": [],
      "providerEventId": "evt_quote_my9e6dm52wirsr",
      "reservationRowId": "df26432f-a0c4-4cf7-a4bf-a42c392d0b9a"
    },
    "reviewStatus": "rejected",
    "reviewNote": "Confirm the fare with the client first.",
    "reviewedBy": "console",
    "reviewedAt": "2026-12-30T00:23:38.735Z",
    "createdAt": "2026-12-30T00:23:37.360Z"
  }
}
```

404 `not_found`, 409 `already_reviewed`, 422 `invalid_payload` or `not_reviewable`.

Response 409:

```json
{
  "ok": false,
  "error": "already_reviewed",
  "message": "This artifact has already been reviewed."
}
```

## Events

### GET /api/events

Query: `status` (`processed`, `failed`, `received`), `eventType`, `q` (event id, type, error or payload text), `limit` (default 40, 1 to 200).

```bash
curl "http://localhost:3000/api/events?status=failed&limit=1"
```

Response 200:

```json
{
  "ok": true,
  "count": 1,
  "events": [
    {
      "id": "018f9e00-23ee-4e8e-9d37-c60b343aa79d",
      "eventId": "evt-1002",
      "eventType": "Quote.Requested",
      "source": "limo-anywhere",
      "transport": "native",
      "signatureStatus": "unverified",
      "status": "failed",
      "routing": "invalid",
      "payload": {
        "payload": {
          "passenger_name": "Mr. Daniel Osei",
          "pickup_datetime": "2027-01-12",
          "pickup_location": "Bellagio",
          "dropoff_location": "Wynn",
          "vehicle_type_requested": "Sedan"
        },
        "event_id": "evt-1002",
        "event_type": "Quote.Requested"
      },
      "normalized": null,
      "error": "pickup_datetime: Must include a pickup time.",
      "attempts": 1,
      "receivedAt": "2026-12-30T00:23:37.248Z",
      "processedAt": "2026-12-30T00:23:37.256Z"
    }
  ]
}
```

### POST /api/events/:id/replay

`:id` is the event's row id. The stored payload is processed again under a new event id. The response is the webhook's, with `replayOf` and `originalEventId`.

Response 202:

```json
{
  "ok": true,
  "eventId": "evt-1001-replay-1798590220646",
  "eventRowId": "02e65ea8-9ea3-4629-b401-6ee3c43324a6",
  "eventType": "Shift.Completed",
  "transport": "native",
  "signature": "simulated",
  "routed": "shift-ingest",
  "summary": "Shift for driver DRV-9 ingested (4 trips). It will feed the next daily audit.",
  "replayOf": "b568b3da-a4bd-4c39-b2f2-abb54c1c77f0",
  "originalEventId": "evt-1001"
}
```

## Workflows

### GET /api/runs

Query: `module` (`booking-letter`, `invoice-reminder`, `daily-audit`), `status` (`running`, `succeeded`, `failed`, `skipped`), `limit` (default 40).

Response 200:

```json
{
  "ok": true,
  "count": 1,
  "runs": [
    {
      "id": "5aa1644c-921e-48e9-9f68-9af6110f9f03",
      "module": "daily-audit",
      "trigger": "cron",
      "eventId": null,
      "status": "succeeded",
      "mode": "simulated",
      "model": "deterministic-composer",
      "latencyMs": 0,
      "inputTokens": 0,
      "outputTokens": 0,
      "retries": 0,
      "summary": "Daily audit complete: 38 trips, $7,723.50, tone 4.2/5, 6 anomalies",
      "error": "ANTHROPIC_API_KEY not configured; deterministic composer used.",
      "output": {
        "kpis": {
          "inquiries": 6,
          "total_trips": 38,
          "drafts_created": 7,
          "revenue_estimate": 7723.5
        },
        "tone": {
          "grade": "Heuristic",
          "score": 4.2,
          "rationale": "Estimated from reply latency and incident counts only. Message wording was not reviewed."
        },
        "anomalies": [
          {
            "detail": "A. Delgado: Late arrival: I-15 closure; Guest left folio in vehicle",
            "category": "Chauffeur incident",
            "severity": "elevated",
            "recommended_action": "Confirm the incident report is filed and the guest has been contacted."
          },
          "..."
        ],
        "overallScore": 4.4,
        "responseTime": {
          "grade": "4 stars",
          "rationale": "Average first response of 13 minutes across 6 inbound communications.",
          "average_seconds": 786
        },
        "sheetReference": "sim-sheets-row-my9e6edb",
        "slackReference": "sim-slack-my9e6ede",
        "recommendations": [
          "Review the replies that exceeded fifteen minutes.",
          "..."
        ]
      },
      "startedAt": "2026-12-30T00:23:38.300Z",
      "finishedAt": "2026-12-30T00:23:38.310Z"
    }
  ]
}
```

### POST /api/invoices/:id/escalate

Drafts a reminder for one invoice now, even if it was drafted before, using its current figures. Any reminder still waiting is closed. If the last one was rejected, its note is given to Claude. An invoice within the threshold, or with nothing owed, is skipped. A paid invoice answers 409 `already_paid`.

Response 200:

```json
{
  "ok": true,
  "runId": "093306f8-7687-4e0e-bf2f-765957f50e20",
  "status": "succeeded",
  "mode": "simulated",
  "summary": "AR reminder drafted for Red Rock Gaming Group (firm): $8,420.50, 47 days past due",
  "draft": {
    "subject": "Outstanding Balance: Invoice PSS-2026-0391 (47 Days Past Due)",
    "body": "Dear Accounts Payable, Red Rock Gaming Group,\n\nOur records indicate th...",
    "escalation_level": "firm",
    "recommended_actions": [
      "Obtain written remittance date",
      "..."
    ],
    "internal_note": "47 days past due, $8,420.50 outstanding."
  }
}
```

### POST /api/invoices/:id/paid

Marks an invoice resolved. It leaves the outstanding balance, gets no more reminders, and any reminder still waiting for review is rejected with `reviewedBy` set to `system`. 404 `not_found`, 409 `already_paid`.

Response 200:

```json
{
  "ok": true,
  "invoice": {
    "id": "b7af8fb4-ecc0-4582-9b49-fd9384398fcd",
    "externalId": "seed-invoice-001",
    "invoiceNumber": "PSS-2026-0391",
    "corporateName": "Red Rock Gaming Group",
    "billingContactEmail": "accounts.payable@redrockgaming.example",
    "balanceDue": "8420.50",
    "daysPastDue": 47,
    "dueDate": "2026-11-13T00:22:10.764Z",
    "status": "resolved",
    "lastEventAt": "2026-12-30T00:23:43.321Z",
    "createdAt": "2026-12-30T00:22:10.771Z"
  }
}
```

## Knowledge

### GET /api/knowledge

All documents and the pricing rules.

Response 200:

```json
{
  "ok": true,
  "documents": [
    {
      "id": "701ef038-6088-42f4-8495-6dc8ac23eb18",
      "slug": "corporate-pricing-rules",
      "name": "Corporate Pricing & Billing Constraints",
      "category": "knowledge_artifact",
      "description": "Convention flat rates versus mileage billing, itemized rate presentati...",
      "xmlContent": "<corporate_pricing_rules version=\"2026.1\" effective=\"2026-01-01\" curre...",
      "version": 1,
      "isActive": true,
      "updatedAt": "2026-12-30T00:22:10.747Z",
      "createdAt": "2026-12-30T00:22:10.747Z"
    },
    "..."
  ],
  "pricingRules": [
    {
      "id": "8e9c0236-8531-42c7-b998-dfa050ac8cc4",
      "vehicleClass": "executive_sprinter",
      "displayName": "Executive Sprinter",
      "flatAirportRate": "215.00",
      "hourlyMinimum": "485.00",
      "hourlyRate": "165.00",
      "perMileRate": "8.50",
      "airportFee": "18.00",
      "fuelSurcharge": "10.00",
      "gratuityPct": "20.00",
      "passengerCapacity": 12,
      "baggageCapacity": 12,
      "notes": "Convention and delegation work. Dispatch confirms the event window for convention rates.",
      "isActive": true
    },
    "..."
  ]
}
```

### PUT /api/knowledge

`{ "slug": "...", "xmlContent": "..." }`, 40 to 200,000 characters. The replaced text is kept as a revision. To restore one, send its text back.

Response 200:

```json
{
  "ok": true,
  "document": {
    "id": "d1e4f9c0-828e-4726-8e3f-5734f9fe9301",
    "slug": "brand-identity",
    "name": "Brand Identity & Voice",
    "category": "system_instruction",
    "description": "Core brand voice guardrails injected into every Claude call: hyper-for...",
    "xmlContent": "<brand_identity version=\"2026.1\">\n  <identity>\n    <name>Personal Seda...",
    "version": 2,
    "isActive": true,
    "updatedAt": "2026-12-30T00:23:43.729Z",
    "createdAt": "2026-12-30T00:22:10.747Z"
  }
}
```

### GET /api/knowledge/revisions?slug=

Earlier versions, newest first.

Response 200:

```json
{
  "ok": true,
  "revisions": [
    {
      "id": "35a498c2-7148-4752-93f5-bb7ddfe9bbe8",
      "slug": "brand-identity",
      "version": 1,
      "xmlContent": "<brand_identity version=\"2026.1\">\n  <identity>\n    <name>Personal Seda...",
      "createdAt": "2026-12-30T00:23:43.722Z"
    }
  ]
}
```

## Pricing

### GET /api/quote

Response 200:

```json
{
  "ok": true,
  "currency": "USD",
  "rules": [
    {
      "vehicleClass": "sedan",
      "displayName": "Executive Sedan",
      "flatAirportRate": 95,
      "hourlyMinimum": 285,
      "hourlyRate": 95,
      "perMileRate": 4.75,
      "airportFee": 12,
      "fuelSurcharge": 6,
      "gratuityPct": 20,
      "passengerCapacity": 3,
      "baggageCapacity": 3,
      "notes": "Default airport transfer class. Meet-and-greet included for corporate accounts."
    },
    "..."
  ]
}
```

### POST /api/quote

Works out a fare and writes nothing. `pickupLocation`, `dropoffLocation`, `vehicleType`; optional `tripType`, `quotedFare`, `passengers`. Errors here are `{ "ok": false, "error", "issues" }`.

```bash
curl -X POST -H "Content-Type: application/json" \
  -d '{"pickupLocation":"Harry Reid International Airport","dropoffLocation":"Bellagio","vehicleType":"Sedan","quotedFare":135.6,"passengers":2}' \
  http://localhost:3000/api/quote
```

Response 200:

```json
{
  "ok": true,
  "breakdown": {
    "mode": "airport_flat",
    "modeLabel": "LAS airport flat rate",
    "vehicleClass": "sedan",
    "vehicleName": "Executive Sedan",
    "distanceMiles": 3.5,
    "durationMinutes": 15,
    "currency": "USD",
    "routeResolved": true,
    "lines": [
      {
        "label": "Airport flat rate (Executive Sedan)",
        "amount": 95,
        "detail": "Las Vegas Strip; approximately 3.5 statute miles / 15 minutes."
      },
      "..."
    ],
    "subtotal": 113,
    "gratuity": 22.6,
    "total": 135.6,
    "fareSource": "limo_anywhere",
    "dispatchFare": 135.6,
    "variance": 0,
    "variancePct": 0,
    "guardrail": "match",
    "quotable": true,
    "reviewReason": null,
    "reviewReasons": [],
    "promptBlock": "<fare_calculation source=\"limo_anywhere+engine\" status=\"match\">\n  <mod..."
  }
}
```

## Samples

### GET and POST /api/simulate

`GET` lists the sample events. `POST { "scenario": "quote-sedan" }` delivers one through the normal pipeline without a signature. `POST` is 403 `simulator_disabled` in production without demo mode.

Response 202:

```json
{
  "ok": true,
  "eventId": "evt_quote_my9e6dm52wirsr",
  "eventRowId": "bad16311-4132-4664-b450-35522c616916",
  "eventType": "Quote.Requested",
  "transport": "native",
  "signature": "simulated",
  "routed": "booking-letter",
  "summary": "Letter drafted for Mr. Marcus Whitcombe: $135.60, fare matches",
  "scenario": "quote-sedan",
  "scenarioLabel": "Quote: Executive Sedan, LAS arrival"
}
```

## Metrics and health

### GET /api/metrics

Response 200:

```json
{
  "ok": true,
  "metrics": {
    "events24h": 10,
    "eventsFailed": 1,
    "eventsProcessed": 9,
    "runs24h": 9,
    "runsSucceeded": 9,
    "runsFailed": 0,
    "avgLatencyMs": 0,
    "tokensUsed": 0,
    "drafts": 7,
    "pendingReview": 3,
    "slackMessages": 5,
    "auditRows": 2,
    "escalatedInvoices": 2,
    "outstandingBalance": 16865.75,
    "totalTrips": 42,
    "totalRevenue": 8336,
    "quotes": 4,
    "knowledgeArtifacts": 4,
    "thresholds": {
      "arEscalationDays": 30
    },
    "integrations": {
      "anthropic": false,
      "google": false,
      "sheets": false,
      "slackAr": false,
      "slackDispatch": false,
      "limoAnywhereSignature": false
    }
  },
  "generatedAt": "2026-12-30T00:23:41.144Z"
}
```

### GET /api/health

Public. 200 when the database answers, otherwise 500.

Response 200:

```json
{
  "ok": true,
  "service": "liveryline",
  "database": "reachable",
  "integrations": {
    "anthropic": false,
    "google": false,
    "sheets": false,
    "slackAr": false,
    "slackDispatch": false,
    "limoAnywhereSignature": false
  },
  "timestamp": "2026-12-30T00:23:44.437Z"
}
```
