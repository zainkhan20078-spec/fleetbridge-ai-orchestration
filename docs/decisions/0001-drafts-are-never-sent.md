# 0001 Drafts are never sent

For developers who want to know why.

## Context

The letters quote fares and ask for money. A wrong one sent to a client is hard to take back, and part of each letter may be written by a model.

## Decision

The application creates Gmail drafts and contains no call that sends mail. Every email draft is recorded as waiting for review. Approving or rejecting records a decision and does nothing else.

## Consequences

- A person sees each message in Gmail before it leaves.
- Drawback: approval does not send, so there is a second step, and the console cannot tell whether the email was sent.
- Drawback: a rejected draft remains in the mailbox until someone deletes it, and could still be sent.
- Drawback: the guarantee rests on the code. The `gmail.compose` scope would allow sending, so anyone holding the service account key could send.
- Slack messages and Sheets rows are internal and are delivered without review.

Code: [gmail.ts](../../src/lib/integrations/google/gmail.ts), [reviews.ts](../../src/lib/drafts/reviews.ts).

[All records](../README.md#decision-records)
