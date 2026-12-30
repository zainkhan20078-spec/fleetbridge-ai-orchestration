<p align="center">
  <img src="docs/media/hero.png" width="100%" alt="Liveryline. Every message drafted. Every decision yours. Beside it, a quote to Dr. Priya Raghavan and a panel headed Your decision, which says to check the fare and offers Approve draft and Reject draft.">
</p>

<p align="center">Liveryline turns a chauffeur company's bookings, overdue invoices and shift reports into drafts that a dispatcher approves or rejects.</p>

<p align="center">
  <a href="#try-it">Try it</a> ·
  <a href="docs/manual/README.md">Manual</a> ·
  <a href="docs/deployment.md">Deploy</a> ·
  <a href="docs/api.md">API</a> ·
  <a href="SECURITY.md">Security</a>
</p>

<p align="center">
  <a href="https://github.com/zainkhan20078-spec/fleetbridge-ai-orchestration/actions/workflows/ci.yml"><img src="https://github.com/zainkhan20078-spec/fleetbridge-ai-orchestration/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-blue" alt="License: PolyForm Noncommercial 1.0.0"></a>
</p>

## Priced by rules, written by Claude, decided by a person

Every booking needs a fare worked out and an email written, often between two phone calls, and a wrong one is hard to take back. Liveryline calculates the fare from your price table and has Claude draft the letter. Nothing reaches a customer until a person has read it, decided, and sent it from Gmail.

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/media/route-phone-dark.png">
  <source media="(max-width: 600px)" srcset="docs/media/route-phone-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/route-dark.png">
  <img src="docs/media/route-light.png" width="100%" alt="The route of a booking. Booking arrives, from dispatch software. Fare is worked out, by your rate rules. Letter is drafted, Claude writes it. You decide: approve or reject, you send.">
</picture>

### Know what needs you

The three drafts that have waited longest for a decision stand on name boards on the Overview. When the fare from dispatch and the calculated fare differ by more than 5%, the board says so before you open it.

<img src="docs/media/plate-decide.png" width="100%" alt="The name board for Dr. Priya Raghavan, a quote for $198.00 marked Check the fare, with other boards to either side.">

### Never send yesterday's letter

A cancelled trip or a paid invoice closes any letter still waiting, once dispatch reports it. Letters you had already approved are listed as out of date, so that they are not sent by mistake.

<img src="docs/media/plate-overtaken.png" width="100%" alt="A panel headed Already approved, now out of date. Ms. Grace Lindqvist, trip cancelled. Silver State Conventions, invoice paid. Each has a link to open the letter.">

### Hear about it when something breaks

If Claude, Gmail, Google Sheets or Slack stops accepting calls, the Overview says which one, since when and what to do. The sidebar shows Problem beside it until a later call succeeds or a day has passed.

<img src="docs/media/plate-attention.png" width="100%" alt="The connection list shows Claude as Problem. Beside it, A connection needs attention: Claude refused the API key. Check ANTHROPIC_API_KEY, then restart the app.">

## Try it

```bash
git clone https://github.com/zainkhan20078-spec/fleetbridge-ai-orchestration.git liveryline
npm --prefix liveryline ci
npm --prefix liveryline run demo
```

With Node.js 22 or newer, open <http://localhost:3000> to use it on sample data with no database or API key. Then practice with [pretend accounts](docs/connections.md#practice-with-pretend-accounts) or follow the [manual](docs/manual/README.md).

<p align="center">
  <a href="docs/media/product.mp4"><img src="docs/media/product.gif" width="100%" alt="The quote for Dr. Priya Raghavan is approved, then the draft for Ms. Elena Vasquez is opened."></a>
</p>

## Built to be trusted

- **Drafts are never sent.** The app [creates Gmail drafts](src/lib/integrations/google/gmail.ts) and has no send call; the [test stand-in](tests/helpers/standins/google.ts) refuses any other Gmail request ([test](tests/unit/integrations/google.test.ts)).
- **The model does no arithmetic.** [Fares are calculated in code](src/lib/bookings/pricing.ts), and a draft that states any other dollar amount is rejected ([test](tests/unit/bookings/letter.test.ts)).
- **The same event never writes two letters.** An event is [stored once](src/lib/events/claim.ts) ([test](tests/integration/events/ingest.test.ts)).
- **Two people cannot both decide.** The status check is [part of the update](src/lib/drafts/reviews.ts) ([test](tests/integration/drafts/review.test.ts)).
- **Production refuses to run open.** Without a password, [the console answers 503](src/proxy.ts) unless demo mode is on ([test](tests/unit/proxy.test.ts)).

## Documentation

| Guide | For |
| --- | --- |
| [Manual](docs/manual/README.md) | The owner and office staff |
| [Connect accounts](docs/connections.md) | Setting up Claude, Google and Slack |
| [Deploy](docs/deployment.md) | Running it on a server |
| [API](docs/api.md) | Calling an endpoint or signing a webhook |
| [Architecture](docs/architecture.md) | How it is built, how it fails and its limits |

## Status

Liveryline has not yet been used with live Claude, Google or Slack accounts, only in simulation and against local stand-ins. It has one shared login, so it cannot record which person made a decision.

## License

Free for individuals' noncommercial use under [PolyForm Noncommercial 1.0.0](LICENSE).
Businesses need [permission or a commercial license](COMMERCIAL-LICENSE.md).
