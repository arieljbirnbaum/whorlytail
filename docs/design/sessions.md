# Sessions

A session is an opaque token, sent as a bearer token or, for browsers, in a cookie ([cookie-sessions.md](cookie-sessions.md)). There is no auth framework: the code is `Accounts.Session`,
`Accounts.SessionPolicy` and the session table in `Accounts.Db`. It follows the OWASP Session
Management and Authentication cheat sheets, as set out below.

## Lifetime

Every session has two clocks, and expires when either runs out.

- **Inactivity timeout** (sliding): a session unused for this long has expired. Each request that
  uses the session moves its last-seen time forward.
- **Absolute lifetime**: a session older than this has expired however busy it was.
- **Touch interval**: a request records its use only when the last record is older than this, so a
  busy session costs one write per interval and not one per request. The recorded last-seen can
  therefore lag the real last use by up to one interval, so a session can expire up to one touch
  interval earlier than the inactivity timeout says. The last-seen only moves forward.

A session expires when `now - lastSeen >= inactivityTimeout` or `now - startedAt >= absoluteLifetime`.
`SessionPolicy.standing` is the one definition of this, and the sweep below uses the same cutoffs.

An expired session is answered with a typed `sessionExpired` error (HTTP 401,
`{"error": {"sessionExpired": {}}}`), distinct from a token the server does not know
(`{"error": {"unauthorized": {}}}`, also 401), so a client can say "your session ran out" instead of
"you are not signed in". Both mean the same thing for the client's next step: log in again.

### Cleanup

Nothing runs in the background. Starting a session (sign-up and log-in) deletes every expired session
of every account first. Until then an expired session stays in the table and keeps answering
`sessionExpired`; after, its token is unknown. Expired rows therefore wait for the next log-in
anywhere, which for a server with users is soon; a server with no log-ins has nothing to clean.

### Time

Times are whole seconds since the epoch in the database. The server reads the clock once per request
through `Env.clock`, which tests replace, so no test sleeps.

## Passwords

`changePassword` (profile command, `currentPassword` and `newPassword`) checks the current password
and stores the new hash. It ends **every** session of the account and starts a new one for the
caller in the same transaction (`Accounts.Db.replacePassword`), so every other session, which may be
one a thief holds, is gone, and the caller's own token is rotated (OWASP: renew the session on a
change of credentials). The response is `{"session": <new token>}`, as for a log-in; the old token no
longer works. A wrong current password is refused as `currentPasswordWrong` (422, not 401, so a client
does not mistake it for a lost session) and changes nothing.

An operator who can run the server binary as the service user can reset a locked-out account with
`whorlytail-server reset-password USERNAME`. The new password is read from stdin (never from
arguments), checked with the same length rule, hashed with `hashPassword`, and stored with
`Accounts.Db.setPasswordEndingSessions`, which ends every session of the account and starts none
(there is no caller to receive a token). A self-serve reset for users is not built yet; accounts have
no email today, so that path needs a separate design.

A new password, at sign-up, in `changePassword`, and in `reset-password`, has at least 8 and at most
255 characters, counted as Unicode code points (so eight emoji are enough and 255 accented letters
are allowed, whatever their bytes). There are no composition rules (OWASP and NIST 800-63B advise
against them). Too short and too long are `passwordTooShort` and `passwordTooLong` (422 for the
profile command; the CLI exits non-zero with the same names). The upper bound limits what hashing one
password can cost. The check runs before any hashing, and in `changePassword` before the current
password is checked. The characters are not normalised: the same text typed in two Unicode forms is two
passwords. Log-in applies no length rule, so passwords from before the rule keep working.

## Configuration

The settings live in a YAML file, whose path is `WHORLYTAIL_CONFIG`. The committed file is
`deploy/server/config.yaml`; deploy.sh installs it next to the binary. It holds nothing secret.

```yaml
sessions:
  inactivityTimeout: "7d"
  absoluteLifetime: "30d"
  touchInterval: "1h"
```

The file is checked in full at startup, and the server refuses to start if:

- the file cannot be read or is not YAML, or a key is given twice;
- it has a key the server does not know, at the top or in `sessions`;
- a key is missing: there are no defaults, so a required value is in the file or the server does not start;
- a value is not a string of a whole number and a unit (`s`, `m`, `h`, `d`), is zero, or is over `365d`;
- `touchInterval` is not shorter than `inactivityTimeout`, or `inactivityTimeout` is longer than `absoluteLifetime`.

The other settings (port, database paths, server name, allowed origin) stay environment variables in
the server environment file the deploy installs.

## OWASP checklist

| Practice | Here |
| --- | --- |
| Token from a CSPRNG, at least 128 bits | 32 random bytes, `crypton`'s `getRandomBytes`, base64url |
| Token carries no meaning | Opaque |
| Only a hash of the token is stored | SHA-256; a leaked database does not leak sessions |
| New token on login, no token before | Every log-in and sign-up makes a new one |
| Invalidate server side on logout | `logOut` deletes the row |
| Idle and absolute timeouts | Above |
| End sessions when the credential changes | `changePassword` and `reset-password` end all of them |
| Token in a header or a cookie, never in a URL | `Authorization: Bearer`, or for browsers the `__Host-session` cookie with `Secure; HttpOnly; SameSite=Strict; Path=/`; see [cookie-sessions.md](cookie-sessions.md) |
| No caching of responses with tokens | `Cache-Control: no-store` on every response |
| Re-authenticate to change the password | The current password is required for `changePassword`; admin `reset-password` needs host access instead |
| Password length, no composition rules | 8 to 255 code points |
| Renew the session on a credential change | `changePassword` gives the caller a new token; admin reset starts none |

`no-store` is set on every response, including resource reads. The version a client keeps for those
reads is in [conditional-requests.md](conditional-requests.md).

Timing of log-in and rate limiting of log-in, sign-up and `changePassword` are in
[login-hardening.md](login-hardening.md). Not covered here: where the client keeps the token.
