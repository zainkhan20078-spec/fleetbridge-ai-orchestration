# Deployment

For whoever runs Liveryline on a server.

- [What you need](#what-you-need)
- [Required secrets](#required-secrets)
- [Database and migrations](#database-and-migrations)
- [Run on Node](#run-on-node)
- [Docker](#docker)
- [Sending events](#sending-events)
- [Scheduling](#scheduling)
- [Claude, Google and Slack](#claude-google-and-slack)
- [Upgrading from 0.1.0](#upgrading-from-010)
- [Checklist](#checklist)

Read the [known limits](architecture.md#limits) first. The Claude, Google and Slack calls have been tested against strict stand-ins, not live accounts, so try each with a test account before relying on it. CI runs the Docker setup on Linux. The production server (`npm start`) has been checked: it refuses to run without the secrets, and it rejects forged sessions, writes from another origin, unsigned webhooks and duplicate deliveries.

## What you need

- Node.js 22 or newer and a Postgres database, or Docker with Compose, which brings both.
- A reverse proxy that terminates TLS. The session cookie is marked `Secure` in production, so sign-in over plain HTTP does not work.

## Required secrets

| Variable | Without it, in production |
| --- | --- |
| `CONSOLE_PASSWORD` | Every page and console API answers 503 |
| `LIMO_ANYWHERE_WEBHOOK_SECRET` | The webhook answers 503 |
| `CRON_SECRET` | The scheduled routes answer 503 |

Also set `SESSION_SECRET` to a long random value, so that a captured cookie cannot be used to guess the password offline with less work. One way to make a value:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Use a different value for each. Leave `DEMO_MODE` unset: it opens the console and loads sample invoices that the overdue check would act on.

Set `PUBLIC_APP_URL` to the address people use, for example `https://dispatch.example.com`.

The proxy in front should pass the `Host` header through and set `X-Forwarded-For` itself, replacing anything the client sent; sign-in throttling uses its first value.

## Database and migrations

Set `DATABASE_URL`, then apply the migrations in `drizzle/`:

```bash
npm run db:migrate
```

Run it before starting a new version. It applies only what is missing. Back up the database before upgrading. With [Docker](#docker), Compose runs it for you.

Vehicle prices and knowledge documents are inserted on first use if they are missing, and never overwritten afterwards. Check them before going live: the prices are samples for the sample operator, in the `pricing_rules` table, and are changed with SQL.

## Run on Node

```bash
npm ci
npm run build
npm start
```

`npm start` runs the standalone server from the build on `PORT` (3000) and `HOST` (0.0.0.0). `GET /api/health` answers 200 when the database answers; it is public.

Run one instance unless you have a reason not to. Sign-in throttling is counted in each process, so several replicas each allow their own set of attempts.

## Docker

CI builds the `Dockerfile` and runs `compose.yaml` on Linux. `compose.yaml` describes Postgres, a one-time migration service and the app, published on `127.0.0.1:3000` only.

1. Copy `.env.example` to `.env`.
2. In `.env`, set `POSTGRES_PASSWORD`, the [required secrets](#required-secrets), `SESSION_SECRET` and `PUBLIC_APP_URL`. The database password goes into a URL, so use only letters, digits, `-` and `_`; the command above that makes a value is safe. Compose expands `$` in this file, so put single quotes around any value that contains one.
3. Run `docker compose up --build -d`. After about half a minute, `docker compose ps` should show the app as `healthy`.
4. Point your TLS proxy at `127.0.0.1:3000`.

Compose sets `DATABASE_URL` itself, so the one in `.env` is not used. The app and database start again after a reboot, provided Docker does. After changing `.env`, run `docker compose up -d`.

`healthy` means the app runs and reaches the database. It does not mean the secrets are set, so send the test event and sign in as in the [checklist](#checklist).

The database is kept in a Docker volume. `docker compose down` keeps it and `docker compose down -v` deletes it. Its password is fixed when the volume is created, so changing `POSTGRES_PASSWORD` later locks the app out.

To back up, and to upgrade after fetching a new version:

```bash
docker compose exec -T db pg_dump -U app app > backup.sql
docker compose up --build -d
```

The second command applies new migrations before starting the app. To run the SQL mentioned in this guide, open a prompt with `docker compose exec db psql -U app app`.

`scripts/docker-smoke.sh` runs these steps against a throwaway database and checks the result. It needs port 3000 free and will not touch an existing `.env` unless given `--replace-env`.

## Sending events

Point Limo Anywhere, or a Zapier webhook step, at:

```
POST https://<your-host>/api/webhooks/limo-anywhere
```

Every delivery, Zapier included, must carry an HMAC-SHA256 signature of the raw body once the secret is set. If your sender cannot sign, add a step that does. See [signing](api.md#signing-a-webhook) and the [redelivery rules](api.md#redelivery-rules). This has not been tested against a real Limo Anywhere account.

## Scheduling

Nothing runs on a timer inside the app. Call the two routes from your scheduler with the cron secret. For example, with cron on a server set to Pacific time:

```cron
0 6 * * 1-5  curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://dispatch.example.com/api/cron/ar-escalation
0 6 * * *    curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://dispatch.example.com/api/cron/daily-audit
```

Cron does not read your shell profile, so define `CRON_SECRET` in the crontab or a script. Both routes also accept `GET`. Repeating the overdue check is safe; repeating the audit writes another row and message.

## Claude, Google and Slack

Follow [connecting real accounts](connections.md): the keys, the Google delegation, the audit sheet and the two Slack webhooks, then `npm run check:connections`.

## Upgrading from 0.1.0

0.1.0 was published as FleetBridge. See the [changelog](../CHANGELOG.md) for every breaking change.

1. Back up the database.
2. Set the [required secrets](#required-secrets). 0.1.0 had no login.
3. Run `npm run db:migrate`. It accepts tables that were created with `drizzle-kit push`, and renames the stored workflows `A`, `B` and `C` to `booking-letter`, `invoice-reminder` and `daily-audit`.
4. Drafts written before the upgrade are not in **Waiting**: they are marked as not needing review. To review them in the console:

   ```sql
   update artifacts set review_status = 'pending' where kind = 'gmail_draft' and review_status = 'not_required';
   ```

5. Knowledge documents and prices already in the database are not overwritten. To use a new default text, paste it in on the Knowledge page.
6. 0.1.0 loaded sample operations data into every database, production included. Remove it before the first overdue check:

   ```sql
   delete from invoices where external_id like 'seed-invoice-%';
   delete from shifts where external_id like 'seed-shift-%';
   -- Nothing but the sample loader writes this table.
   delete from communication_logs;
   ```

7. Start with `npm start`, not `next start`.

## Checklist

- [ ] HTTPS in front, with `Host` preserved and `X-Forwarded-For` set by the proxy
- [ ] `CONSOLE_PASSWORD`, `SESSION_SECRET`, `LIMO_ANYWHERE_WEBHOOK_SECRET`, `CRON_SECRET` set and different
- [ ] `DEMO_MODE` and `SEED_DEMO_DATA` unset
- [ ] `PUBLIC_APP_URL` set
- [ ] Migrations applied and backups scheduled
- [ ] Prices and knowledge documents reviewed
- [ ] A signed test event accepted and an unsigned one refused
- [ ] Each connected service shows as live in the sidebar, and one draft, row and message checked by eye
- [ ] Both scheduled jobs run once by hand
