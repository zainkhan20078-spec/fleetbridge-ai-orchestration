# 0004 Redelivery and idempotency

For developers who want to know why.

## Context

Webhook senders retry. A retry must not produce a second letter, and a failed event must not be lost.

## Decision

Each event is inserted under a unique pair of source and event id before processing. The id is the delivery id from the sender; record ids such as a reservation number are not used, because unrelated deliveries share them. Without a delivery id, a SHA-256 digest of the body is used. A repeat of a processed event answers 200 and does nothing. A repeat of a failed event, or of one stuck in progress for 5 minutes, is processed again, except when it failed validation. Before writing a booking letter the pipeline checks whether one already exists for that event.

## Consequences

- Senders can retry freely.
- Drawback: without a delivery id, any change to the body makes a new event.
- Drawback: processing happens inside the request, so a slow model call holds the sender's connection open.
- Drawback: a failure after the Gmail draft was created but before it was recorded can leave a second draft after a retry.
- Replay in the console deliberately uses a new id, so it can produce a second draft.

Code: [claim.ts](../../src/lib/events/claim.ts), [normalize.ts](../../src/lib/events/normalize.ts). Tests: [ingest](../../tests/integration/events/ingest.test.ts), [normalize](../../tests/unit/events/normalize.test.ts).

[All records](../README.md#decision-records)
