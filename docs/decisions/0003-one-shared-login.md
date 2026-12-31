# 0003 One shared login

For developers who want to know why.

## Context

The console is for a small dispatch team. User accounts would add sign-up, password reset and roles.

## Decision

One password from the environment. A successful sign-in sets a signed, stateless cookie that lasts 12 hours. In production without a password the console refuses to serve.

## Consequences

- No user data to store or protect.
- Drawback: a review is recorded as made by `console`, not by a person.
- Drawback: there are no roles. Anyone who can sign in can do everything.
- Drawback: signing out clears the browser's cookie but cannot revoke a copy of it. Changing the password or `SESSION_SECRET` ends all sessions.
- Drawback: failed attempts are counted per process and reset on restart. A flood of wrong passwords can lock everyone out for up to 15 minutes.

Put the console behind your own identity provider or VPN if you need more than this.

Code: [session.ts](../../src/lib/auth/session.ts), [throttle.ts](../../src/lib/auth/throttle.ts). Test: [session](../../tests/unit/auth/session.test.ts).

[All records](../README.md#decision-records)
