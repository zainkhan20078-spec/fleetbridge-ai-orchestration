#!/usr/bin/env bash
# Runs the Docker deployment the way docs/deployment.md describes it, then checks
# that it behaves. Needs Docker with Compose v2, curl and openssl. Takes port 3000.
#
#   bash scripts/docker-smoke.sh                 # refuses to run if .env exists
#   bash scripts/docker-smoke.sh --replace-env   # sets .env aside and restores it
#
# It uses its own Compose project, so an existing deployment's containers and
# volumes are left alone, and removes what it created when it ends.
set -Eeuo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

replace_env=false
case "${1:-}" in
  "") ;;
  --replace-env) replace_env=true ;;
  *) echo "usage: $0 [--replace-env]" >&2; exit 2 ;;
esac

if [ -e .env ] && [ "$replace_env" != true ]; then
  echo ".env exists. Re-run with --replace-env to set it aside for the run and restore it after." >&2
  exit 2
fi
for tool in docker curl openssl; do
  command -v "$tool" >/dev/null || { echo "$tool is required" >&2; exit 2; }
done
docker compose version >/dev/null

BASE=http://127.0.0.1:3000
if curl -s -o /dev/null --max-time 3 "$BASE"; then
  echo "Something already answers on port 3000; stop it first." >&2
  exit 2
fi

# Shell variables override .env during Compose interpolation.
unset POSTGRES_PASSWORD
export COMPOSE_PROJECT_NAME="liveryline-smoke-$$"
export COMPOSE_FILE=compose.yaml

tmp=$(mktemp -d)
env_backup=""
env_written=false

cleanup() {
  status=$?
  trap - EXIT INT TERM ERR
  set +e
  if [ "$env_written" = true ]; then
    if [ "$status" -ne 0 ]; then
      echo "--- containers ---"
      docker compose ps -a
      echo "--- logs ---"
      docker compose logs --no-color --timestamps --tail 200
    fi
    # Compose cannot even tear down while a required variable is empty.
    POSTGRES_PASSWORD=cleanup docker compose down -v --rmi local --remove-orphans --timeout 10 >/dev/null 2>&1
    rm -f .env
  fi
  if [ -n "$env_backup" ]; then mv "$env_backup" .env; fi
  rm -rf "$tmp"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

step() { printf '\n==> %s\n' "$*"; }
ok() { printf '    ok: %s\n' "$*"; }
fail() { printf '    FAIL: %s\n' "$*" >&2; exit 1; }
trap 'echo "    FAIL: line $LINENO: $BASH_COMMAND" >&2' ERR

equals() { [ "$1" = "$2" ] || fail "$3 (expected '$2', got '$1')"; ok "$3"; }
contains() { case "$1" in *"$2"*) ok "$3" ;; *) fail "$3 (got: ${1:0:600})" ;; esac; }

# Sets `code` and `body`. Arguments are passed to curl.
request() {
  code=$(curl -sS --max-time 30 -o "$tmp/body" -w '%{http_code}' "$@")
  body=$(cat "$tmp/body")
}

set_env() {
  grep -v "^$1=" .env >"$tmp/env" || true
  printf '%s=%s\n' "$1" "$2" >>"$tmp/env"
  cat "$tmp/env" >.env
}

# MSYS_NO_PATHCONV stops Git Bash on Windows rewriting paths meant for the container.
in_app() { MSYS_NO_PATHCONV=1 docker compose exec -T app "$@" </dev/null; }
sql() { docker compose exec -T db psql -U app -d app -v ON_ERROR_STOP=1 -tAc "$1" </dev/null | tr -d '\r'; }
container() { docker compose ps -a -q "$1"; }
inspect() { docker inspect -f "$2" "$(container "$1")"; }

wait_healthy() {
  local state="" i
  for i in $(seq 1 90); do
    state=$(inspect app '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{end}}' 2>/dev/null || true)
    case "$state" in
      running/healthy) ok "app container is healthy"; return 0 ;;
      running/starting) ;;
      *) fail "app container is $state" ;;
    esac
    sleep 2
  done
  fail "app did not become healthy in time (last state: $state)"
}

# Throwaway values. The console password holds a '$' to check the guide's quoting advice.
db_password=$(openssl rand -hex 24)
console_random=$(openssl rand -hex 16)
console_password="smoke-\$HOME-$console_random"
session_secret=$(openssl rand -hex 32)
webhook_secret=$(openssl rand -hex 32)
cron_secret=$(openssl rand -hex 32)

step "Guide step 1: copy .env.example to .env"
if [ -e .env ]; then
  env_backup=".env.smoke-backup.$$"
  mv .env "$env_backup"
fi
env_written=true
(umask 077 && cp .env.example .env)

step "Guide step 2: set POSTGRES_PASSWORD and the required secrets"
set_env POSTGRES_PASSWORD "$db_password"
set_env CONSOLE_PASSWORD "'$console_password'"
set_env SESSION_SECRET "$session_secret"
set_env LIMO_ANYWHERE_WEBHOOK_SECRET "$webhook_secret"
set_env CRON_SECRET "$cron_secret"
set_env PUBLIC_APP_URL "$BASE"

step "Guide step 3: docker compose up --build -d"
docker compose up --build -d
wait_healthy

step "Migrations, health and first run"
equals "$(inspect migrate '{{.State.ExitCode}}')" 0 "migrate exited 0"
expected_migrations=$(find drizzle -maxdepth 1 -name '*.sql' | wc -l | tr -d ' ')
equals "$(sql 'select count(*) from drizzle.__drizzle_migrations')" "$expected_migrations" "every migration is recorded"
request "$BASE/api/health"
equals "$code" 200 "health answers 200"
contains "$body" '"database":"reachable"' "health reports the database reachable"
for service in db app; do
  equals "$(inspect "$service" '{{.HostConfig.RestartPolicy.Name}}')" unless-stopped "$service restarts after a reboot"
done
equals "$(docker compose port app 3000 | tr -d '\r')" 127.0.0.1:3000 "app is published on loopback only"

step "Processes do not run as root"
uid=$(in_app cat /proc/1/status | awk '/^Uid:/ {print $2}')
[ -n "$uid" ] && [ "$uid" != 0 ] || fail "app process runs as uid '$uid'"
ok "app process runs as uid $uid"
equals "$(docker inspect -f '{{.Config.User}}' "$(inspect migrate '{{.Image}}')")" node "migrate image runs as node"

step "Sign-in"
for path in / /events /outbox; do
  request -D "$tmp/headers" "$BASE$path"
  location=$(sed -n 's/^[Ll]ocation: *//p' "$tmp/headers" | tr -d '\r')
  equals "$code" 307 "$path redirects"
  case "$location" in
    /login\?* | "$BASE"/login\?*) ok "$path goes to the login page" ;;
    *) fail "$path redirects to '$location'" ;;
  esac
done
request "$BASE/login"
equals "$code" 200 "login page loads"
asset=$(printf '%s' "$body" | grep -o '/_next/static/[^"\\ ]*\.css' | head -n 1 || true)
[ -n "$asset" ] || fail "login page links no stylesheet"
request "$BASE$asset"
equals "$code" 200 "static assets are in the image"
request "$BASE/api/metrics"
equals "$code" 401 "API refuses a request without a session"

request -X POST -H 'Content-Type: application/json' -d '{"password":"wrong"}' "$BASE/api/auth/login"
equals "$code" 401 "wrong password is refused"
request -D "$tmp/headers" -X POST -H 'Content-Type: application/json' \
  -d "{\"password\":\"$console_password\"}" "$BASE/api/auth/login"
equals "$code" 200 "right password is accepted"
# Sent by hand: the cookie is Secure and this request is plain HTTP.
cookie=$(sed -n 's/^[Ss]et-[Cc]ookie: *\(liveryline_session=[^;]*\).*/\1/p' "$tmp/headers" | head -n 1)
[ -n "$cookie" ] || fail "no session cookie was set"
contains "$(cat "$tmp/headers")" Secure "session cookie is marked Secure"
signed_in() { request -H "Cookie: $cookie" "$@"; }

signed_in "$BASE/"
equals "$code" 200 "console renders when signed in"
signed_in "$BASE/api/metrics"
equals "$code" 200 "API answers when signed in"

step "No sample data in production"
signed_in -X POST -H 'Content-Type: application/json' -d '{"scenario":"quote-sedan"}' "$BASE/api/simulate"
equals "$code" 403 "sample events are refused"
contains "$body" simulator_disabled "refusal says the simulator is disabled"
# Prices show that first-use seeding has run, so the empty tables mean something.
[ "$(sql 'select count(*) from pricing_rules')" -gt 0 ] || fail "prices were not loaded"
for table in invoices shifts communication_logs reservations artifacts; do
  equals "$(sql "select count(*) from $table")" 0 "$table is empty"
done

step "Webhook"
event='{"event_type":"Quote.Requested","event_id":"smoke-quote-1","payload":{"passenger_name":"Smoke Passenger","passenger_email":"smoke@example.com","pickup_datetime":"2031-06-15T18:30:00Z","pickup_location":"Harry Reid International Airport, Terminal 1","dropoff_location":"Wynn Las Vegas","vehicle_type_requested":"Sedan"}}'
hmac() { printf '%s' "$event" | openssl dgst -sha256 -hmac "$1" | sed 's/^.* //'; }
deliver() { request -X POST -H 'Content-Type: application/json' "$@" --data-binary "$event" "$BASE/api/webhooks/limo-anywhere"; }
deliver
equals "$code" 401 "unsigned event is refused"
deliver -H "x-limo-anywhere-signature: sha256=$(hmac not-the-secret)"
equals "$code" 401 "wrongly signed event is refused"
signature="sha256=$(hmac "$webhook_secret")"
deliver -H "x-limo-anywhere-signature: $signature"
equals "$code" 202 "signed event is accepted"
contains "$body" '"signature":"verified"' "signature is recorded as verified"
deliver -H "x-limo-anywhere-signature: $signature"
equals "$code" 200 "redelivery is answered 200"
contains "$body" '"duplicate":true' "redelivery is recognized"

step "Review the draft"
equals "$(sql "select count(*) from artifacts where kind = 'gmail_draft' and review_status = 'pending'")" 1 "one draft is waiting"
draft_id=$(sql "select id from artifacts where kind = 'gmail_draft'")
signed_in "$BASE/api/artifacts?reviewStatus=pending"
contains "$body" "$draft_id" "draft is listed as waiting"
signed_in -X POST -H 'Content-Type: application/json' -d '{"decision":"approved"}' "$BASE/api/artifacts/$draft_id/review"
equals "$code" 200 "approval is accepted"
contains "$body" '"reviewStatus":"approved"' "draft is approved"

step "Scheduled jobs"
request -X POST -H 'Authorization: Bearer wrong' "$BASE/api/cron/ar-escalation"
equals "$code" 401 "wrong cron secret is refused"
request -X POST -H "Authorization: Bearer $cron_secret" "$BASE/api/cron/ar-escalation"
equals "$code" 200 "overdue check runs with the cron secret"

snapshot() {
  sql "select (select count(*) from webhook_events), (select count(*) from reservations),
    (select count(*) from artifacts), (select review_status from artifacts where id = '$draft_id'),
    (select count(*) from drizzle.__drizzle_migrations)"
}
before=$(snapshot)

step "Migrating again is harmless"
for run in 1 2; do
  docker compose run --rm -T migrate </dev/null || fail "migrate run $run failed"
  equals "$(snapshot)" "$before" "data is unchanged after run $run"
done

step "Data survives a restart"
docker compose restart
wait_healthy
equals "$(snapshot)" "$before" "data is unchanged"
signed_in "$BASE/api/artifacts?reviewStatus=approved"
contains "$body" "$draft_id" "session and approval survive"

step "Stopping is graceful"
started=$(date +%s)
docker compose stop app
took=$(($(date +%s) - started))
exit_code=$(inspect app '{{.State.ExitCode}}')
[ "$took" -lt 9 ] || fail "app took ${took}s to stop"
case "$exit_code" in
  0 | 143) ok "app stopped in ${took}s with exit code $exit_code" ;;
  *) fail "app exited with code $exit_code" ;;
esac

step "Data survives down and up"
docker compose down
docker compose up -d
wait_healthy
equals "$(inspect migrate '{{.State.ExitCode}}')" 0 "migrate exited 0 on an existing database"
equals "$(snapshot)" "$before" "data is unchanged"

step "Backup command from the guide"
docker compose exec -T db pg_dump -U app app </dev/null >"$tmp/backup.sql"
grep -q 'Smoke Passenger' "$tmp/backup.sql" || fail "the backup lacks the booking"
ok "backup holds the booking"

step "Secrets are not in the images"
printf '%s\n' "$db_password" "$console_random" "$session_secret" "$webhook_secret" "$cron_secret" >"$tmp/secrets"
for service in app migrate; do
  image=$(inspect "$service" '{{.Image}}')
  {
    docker history --no-trunc "$image"
    docker image inspect "$image"
  } >"$tmp/metadata"
  if grep -q -F -f "$tmp/secrets" "$tmp/metadata"; then fail "a secret is in the $service image history or config"; fi
  ok "$service image history and config hold no secret"
  probe=$(docker create "$image")
  docker export "$probe" >"$tmp/image.tar"
  docker rm "$probe" >/dev/null
  if grep -q -a -F -f "$tmp/secrets" "$tmp/image.tar"; then fail "a secret is in the $service image files"; fi
  ok "$service image files hold no secret"
  tar -tf "$tmp/image.tar" >"$tmp/files"
  if grep -E '^app/(.*/)?\.env($|\.)' "$tmp/files" | grep -v '/node_modules/'; then fail "an env file is in the $service image"; fi
  ok "$service image holds no env file"
  rm "$tmp/image.tar"
done

step "Logs"
docker compose logs --no-color >"$tmp/logs" 2>&1
if grep -q -F -f "$tmp/secrets" "$tmp/logs"; then fail "a secret is in the logs"; fi
ok "logs hold no secret"
if grep -E 'EACCES|EPERM' "$tmp/logs"; then fail "a permission error was logged"; fi
ok "no permission errors"

step "Without the required secrets the app fails closed"
for name in CONSOLE_PASSWORD SESSION_SECRET LIMO_ANYWHERE_WEBHOOK_SECRET CRON_SECRET; do
  set_env "$name" ""
done
docker compose up -d
wait_healthy
request "$BASE/"
equals "$code" 503 "pages answer 503"
signed_in "$BASE/api/metrics"
equals "$code" 503 "console API answers 503, even with an old session"
request -X POST -H 'Content-Type: application/json' -d '{"password":""}' "$BASE/api/auth/login"
equals "$code" 503 "sign-in answers 503"
deliver -H "x-limo-anywhere-signature: $signature"
equals "$code" 503 "webhook answers 503"
request -X POST -H "Authorization: Bearer $cron_secret" "$BASE/api/cron/ar-escalation"
equals "$code" 503 "scheduled route answers 503"

set_env POSTGRES_PASSWORD ""
if docker compose config >"$tmp/config" 2>&1; then fail "Compose accepted an empty POSTGRES_PASSWORD"; fi
contains "$(cat "$tmp/config")" POSTGRES_PASSWORD "Compose refuses an empty POSTGRES_PASSWORD"

printf '\nDocker smoke test passed.\n'
