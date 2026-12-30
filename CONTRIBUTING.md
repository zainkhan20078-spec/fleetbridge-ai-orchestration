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

## Checks

```bash
npm run check      # type check, lint, unit and integration tests
npm run build
npx playwright install chromium   # once
npm run test:e2e                  # browser tests
```

Stop a running demo or dev server before the browser tests and the build.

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

`type` is `feat`, `fix`, `docs`, `test`, `build` or `ci`.
The body says why, what the owner notices and how it was checked.

## Screenshots and recordings

With ffmpeg on your path, `npm run media` starts the demo, records it and rewrites `docs/media/`. Stop any other demo or dev server first. See [scripts/capture.ts](scripts/capture.ts).
