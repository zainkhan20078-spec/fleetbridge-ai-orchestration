# 0002 Prices are calculated outside the model

For developers who want to know why.

## Context

A language model can state a plausible but wrong figure.

## Decision

Fares are calculated in code from the price table and given to the model as fixed lines. A model draft containing a dollar amount that was not supplied, or missing the total of a matching fare, is rejected and replaced by the template. The letter states the calculated fare. If dispatch's fare differs by more than 5%, or the vehicle, route or passenger count is in doubt, the draft is flagged.

## Consequences

- The same trip always prices the same, and each line can be checked.
- Drawback: the letter can differ from what dispatch quoted. A person has to resolve it.
- Drawback: distances come from a small built-in list of Las Vegas areas, so unusual routes use an estimate and are flagged.
- Drawback: the amount check recognizes figures written with a `$` sign. A figure written another way is not caught, which is one reason a person reads every draft.
- Drawback: changing prices means editing database rows.

Code: [pricing.ts](../../src/lib/bookings/pricing.ts), [amounts.ts](../../src/lib/claude/amounts.ts). Tests: [pricing](../../tests/unit/bookings/pricing.test.ts), [letters](../../tests/unit/bookings/letter.test.ts).

[All records](../README.md#decision-records)
