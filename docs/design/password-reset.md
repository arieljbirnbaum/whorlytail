# User password reset (verified email)

Self-serve recovery for accounts that have a **verified** email address. The operator
CLI `reset-password USERNAME` (password on stdin) remains; this path is for people who
cannot reach an operator.

## Flow

1. A signed-in user asks to change email with profile command `requestEmailChange`
   (`email`). The server stores a pending address and emails a one-time verification
   link. The profile query shows `email: null` until verification succeeds, or the
   previously verified address until a new one is confirmed.
2. Opening the link (or submitting the token) runs account command `verifyEmail`
   (`token`). That address becomes the account's verified email. Only one verified
   address per account; a verified address may belong to at most one account.
3. Signed out, `requestPasswordReset` (`username`) always answers accepted. When that
   username has a verified email, the server emails a one-time reset link. When it does
   not, nothing is mailed. The answer does not say which case applied.
4. `completePasswordReset` (`token`, `newPassword`) checks the token, stores the new
   hash with the same rules as `changePassword`, and ends every session of the account.
   No new session is started; the user logs in with the new password.

Tokens are random (same construction as invites), stored only as SHA-256 hashes, and
expire (lifetimes in `config.yaml`). Using a token deletes it. Requesting a new email
change or password reset invalidates earlier unused tokens of that kind for the account.

## Mail

Outbound mail is sent from a `*.ailurid.app` address configured in `config.yaml`
(`mail.fromAddress`, `mail.fromName`, `mail.appOrigin` for links). Delivery is either:

- `kind: log` — write a header line (recipient and subject only) to stderr, with no
  in-process retention of message bodies. Unit tests that need the body build their own
  recording `Mailer`. The Playwright integration harness may set `WHORLYTAIL_MAIL_CAPTURE`
  to a file path so the server also appends full messages there for `/__test/mail`. A pull
  request preview sets it too, so that its links can be opened.
- `kind: smtp` — authenticated SMTPS. Non-secret host, port, and username live in the
  file; the password is only `WHORLYTAIL_SMTP_PASSWORD` in the process environment.

Production is intended to use Cloudflare Email Sending (`smtp.mx.cloudflare.net:465`,
username `api_token`, password an API token with Email Sending Edit). Onboarding the
sending domain under Cloudflare DNS is an ops step outside this repository.

## Rate limits

| Command | Per client | Per target |
| --- | --- | --- |
| `requestPasswordReset` | `requestPasswordReset.perClient` | `requestPasswordReset.perUsername` |
| `completePasswordReset` | `completePasswordReset.perClient` | |
| `verifyEmail` | `verifyEmail.perClient` | |
| `requestEmailChange` | `requestEmailChange.perClient` | `requestEmailChange.perAccount` |

Failed `completePasswordReset` and `verifyEmail` attempts (bad or expired token) keep
their tokens. Successful completion does not clear other buckets. Names that cannot be
usernames are not counted on the per-username reset limiter.

## Wire

Account commands (no session), closed objects:

```json
{ "account": { "command": "requestPasswordReset", "username": "ada" } }
{ "account": { "command": "completePasswordReset", "token": "…", "newPassword": "…" } }
{ "account": { "command": "verifyEmail", "token": "…" } }
```

Profile (signed in):

```json
{ "profile": { "command": "requestEmailChange", "email": "ada@example.com" } }
```

Profile query `account` result:

```json
{
  "username": "ada",
  "timeZone": "Europe/Berlin",
  "email": null
}
```

or, when verified:

```json
{
  "username": "ada",
  "timeZone": "Europe/Berlin",
  "email": { "address": "ada@example.com", "verified": true }
}
```

A pending change does not appear on the wire; only the verified address does.

## Web client

On the auth screen: request reset by username; complete reset when the page opens with
`?reset=<token>`, and verify an email with `?verify=<token>`. The token leaves the address bar
at once. Sign-up asks for an email and requests its verification as soon as the account exists.
Settings, once they exist, request an email change and show the verified address. The
real-server integration front exposes outbound mail under `/__test/mail` for Playwright.
