# Security

## Reporting a problem

Use GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue for a security problem.

The repository owner has to enable this (Settings, then Code security, then Private vulnerability reporting). If the button is missing, open an issue that asks for a private channel and include no details.

No response time is promised.

## Supported versions

Only the latest version on the default branch receives fixes.

## What protects a deployment

- One shared console password with a signed, HttpOnly, SameSite=Lax cookie, Secure in production.
- Writes from another origin are refused.
- HMAC-SHA256 signatures on the webhook and a bearer secret on the scheduled routes.
- In production without demo mode, missing secrets close the affected routes.
- Security headers including a content security policy, set in [next.config.ts](next.config.ts).

## What it does not do

- No user accounts, roles or per-person audit trail.
- No revocation of a copied session cookie before it expires, short of changing the password or `SESSION_SECRET`.
- Sign-in throttling is per process.
- The content security policy allows inline scripts and styles.
- `GET /api/health` and `GET /api/webhooks/limo-anywhere` are public and say which integrations or signature checks are configured.
- Demo mode and `npm run demo` run without a password. Never expose them with real data.
- The Gmail scope in use permits sending; protect the service account key.

Deployment steps are in [docs/deployment.md](docs/deployment.md).
