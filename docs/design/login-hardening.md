# Log-in hardening

What stops the log-in, sign-up and `changePassword` commands being used to guess passwords or
invite codes, to find out which names exist, or to exhaust the server. It follows the OWASP
Authentication cheat sheet (generic errors, same response time, throttling) and the usual
approach to rate limiting. Nothing here is specific to Whorlytail.

The code is `Accounts.PasswordHasher` and `Accounts.Gate` (hashing), `Api.RateLimit`,
`Api.ClientAddress` (limits) and `Api.Account` (the log-in path). The numbers are in
`deploy/server/config.yaml`; the server refuses to start without them.

## A name that does not exist looks like a wrong password

`logIn` for an unknown name does the same work as for a known one: it checks the password
against a **made-up Argon2id hash**, created once at startup with the current cost parameters
(`Accounts.PasswordHasher`), and answers `invalidCredentials`, the same error and status as for a
wrong password. Without the check the unknown-name answer would come back in microseconds and a
known name's in tens of milliseconds, which tells an attacker which names have accounts.

The check is tested without a clock: a hasher that records every hash a password is checked
against shows that an unknown name, and a text that cannot be a name at all, cause exactly one
check against the made-up hash, and a known name one check against its stored hash. Another test
shows the made-up hash has the current cost.

Not hidden: `signUp` says `usernameTaken`. Names are public to anyone who can sign up, and a
generic answer there would make sign-up unusable. Sign-up needs an invite and is rate limited.

## Rate limits

Three commands are limited, each by the **client** and, where it makes sense, by the **target**:

| Command | Per client | Per target |
| --- | --- | --- |
| `logIn` | `logIn.perClient` | `logIn.perUsername`, by the name tried |
| `signUp` | `signUp.perClient` | |
| `changePassword` | `changePassword.perClient` | `changePassword.perAccount` |
| `requestPasswordReset` | `requestPasswordReset.perClient` | `requestPasswordReset.perUsername` |
| `completePasswordReset` | `completePasswordReset.perClient` | |
| `verifyEmail` | `verifyEmail.perClient` | |
| `requestEmailChange` | `requestEmailChange.perClient` | `requestEmailChange.perAccount` |

Each limit is a **token bucket**: `attempts` tries at once, refilled evenly over `per` (a limit
of 30 failed log-ins per 15 minutes gives a try back every 30 seconds). It is kept as the generic
cell rate algorithm, which needs one stored time per key instead of a count and a timestamp. A
refused try spends nothing. For **log-in**, only failed attempts keep their tokens: the limit is
checked before the password is verified, a success puts the client's token back, and a success
also **clears the username's bucket** (so earlier wrong guesses against that name are forgotten).
The per-client bucket is never cleared wholesale — that would let one valid account wipe failed
guesses at other names from the same network. Sign-up and `changePassword` still count every try.
The limit is in memory and starts empty when the server restarts; there is one server process.

A limited request is answered **429** with `Retry-After: <seconds>` and the typed error
`{"error": {"rateLimited": {"retryAfterSeconds": n, "scope": "client"|"username"|"account"}}}`.
`scope` says which limit fired. The seconds are the time until the key holds a whole token again,
rounded up. The site can read `Retry-After` because the CORS response exposes it
(`Access-Control-Expose-Headers`).

### Order, and why a name cannot be locked out by one client

The client's limit is checked first and the name's only if that passes, so a client that is over
its limit spends nothing of anyone's name. `logIn.perUsername` is larger than `logIn.perClient`
on purpose: one client cannot use up a name's allowance by itself, so locking somebody out needs
several clients. That is the usual trade-off of per-name limits (they can be abused to annoy an
account holder) and the reason the name's limit is generous: it caps a distributed guesser at
`attempts` per `per` against one name, which is the point, and costs the owner only a short wait.

Only names that can exist (`usernameIsValid`: 1 to 64 characters, no control characters, no leading
or trailing whitespace) are counted. An attacker cannot fill the limiter with arbitrary text, and an unlimited-length name
is never stored.

### Memory is bounded

Each limiter remembers at most `maxTrackedKeys` keys. A bucket that has refilled is the same as
no bucket, so those are forgotten first; if the limiter is still full the buckets closest to
refilling are dropped, down to half the maximum so that this does not run on every request.
Forgetting a bucket only gives that key its tries back. An IPv6 client is counted by its /64, the
smallest block a subscriber normally gets, so one subscriber cannot hold billions of keys.

### Who the client is, and why the header cannot be spoofed

The server listens on **127.0.0.1 only**; the only things that can open a connection to it are
processes on the same host. The proxy that does so is `cloudflared`. Cloudflare sets `CF-Connecting-IP`
to the address it saw the browser connect from, and cloudflared forwards it. (Cloudflare's
documentation: *"CF-Connecting-IP provides the client IP address connecting to Cloudflare to the
origin web server."*)

`Api.ClientAddress.clientKey` therefore does this:

1. If the connection is from the loopback interface (127.0.0.0/8 or ::1), the client is the address
   in `CF-Connecting-IP`, if it is exactly one address (no spaces, no list, nothing else).
2. If the connection is from loopback and the header is missing or not an address, the client
   is the loopback address. All such requests share one bucket, so a failure of this assumption
   makes the limits stricter rather than absent.
3. If the connection is from anywhere else, the client is that connection's address and the header
   is **ignored**. This cannot happen while the server listens on 127.0.0.1; it is here so that
   changing the listening address does not turn the header into a spoofing hole.
4. `X-Forwarded-For` is never read; a client can add to it.

So a browser cannot choose its own bucket: it reaches the server only through Cloudflare, which
supplies the header, and nothing else can reach the port. The risk to watch is **anything else on
the same host that can open a local connection**; such a process could claim any address, but it can
already do more than that. Tests: from the tunnel, different header values are different clients;
from another address, changing the header changes nothing; from loopback without a usable header,
everyone is one client.

## Bounded hashing

Argon2id costs 64 MiB for each hash or check, and the service has `MemoryMax=512M`. Without a
bound, a burst of log-ins could exhaust memory long before the rate limits mattered (each client
is allowed several tries). `Accounts.Gate` lets `passwordHashing.maxConcurrent` hashes run at once
and `passwordHashing.maxQueued` more wait for a turn; anything past that is answered **503** with
`Retry-After: 1` and the typed error `{"error": {"serverBusy": {"retryAfterSeconds": 1}}}` straight away, instead of
queuing without limit. The turn is given back however the work ends, including on an exception.
With the proposed 2 and 8, hashing uses at most 128 MiB.

The rate limits are checked before the gate, and the gate before the database, so a refused
request costs a few map lookups.

Not limited: a log-in with a very long password is still checked, so that a password set before
the length rule keeps working. The request body limit (1 MiB) bounds the hashing input, and Argon2
over that is a fixed number of blocks, so the cost is the same 64 MiB and a similar time.

## Cloudflare: proposed rule (not applied)

**Nothing in Cloudflare has been changed.** The in-server limits are the ones that know about
names and accounts; a Cloudflare rule is a cheap first line that stops floods before they reach
the host. On the **free plan**, the limits of the product are (Cloudflare docs, *Rate limiting
rules*, Availability):

- one rule;
- the expression can use only `Path` and `Verified Bot` (no host, no method, no body);
- the counter is per IP (and per Cloudflare data centre);
- the counting period is 10 s and the block lasts 10 s, nothing else.

So the rule can tell the API paths from other paths but not `logIn` from other commands. It is a flood
guard, not a guessing guard, and it is set well above what the site does:

| Field | Value |
| --- | --- |
| Name | `whorlytail-api flood guard` |
| If incoming requests match | Custom filter expression: `(http.request.uri.path in {"/rpc" "/query"})` |
| Counting characteristic | IP |
| Requests | 40 |
| Period | 10 seconds |
| Action | Block |
| Duration | 10 seconds |

As a dashboard path: Security → Security rules → Create rule → Rate limiting rules. As an
API/Terraform body (zone ruleset phase `http_ratelimit`):

```json
{
  "description": "whorlytail-api flood guard",
  "expression": "(http.request.uri.path in {\"/rpc\" \"/query\"})",
  "action": "block",
  "ratelimit": {
    "characteristics": ["cf.colo.id", "ip.src"],
    "period": 10,
    "requests_per_period": 40,
    "mitigation_timeout": 10
  }
}
```

Things to know before turning it on:

- The path is matched across the whole DNS zone, since the free plan cannot match the
  host. A zone that also serves `/rpc` or `/query` on another host needs a host match
  (a paid plan) or another path.
- 40 requests per 10 seconds is 4 a second from one address (to `/rpc` and `/query` together); the
  site makes a few requests per page. Shared addresses (an office, a mobile carrier) count together, so the number is generous.
- Cloudflare's counters are per data centre and may lag by a few seconds, so this does not give
  an exact count; the server's own limits do.
- A request blocked by Cloudflare is answered by Cloudflare, with no CORS headers, so the browser
  shows it as a failed request rather than as a readable 429. The server's own 429 is readable.
- The rule counts every request, including ones the server would accept. It does not replace the
  limits above, and the server's limits do not rely on it.

## Operating it

- The limits and the hashing bound are in `config.yaml`, in the same file as the session
  timeouts, with the same checks: unknown keys, missing keys, keys given twice, a bad duration
  and an out-of-range number each stop the server at startup. All values are proposals.
- `passwordHashing.maxConcurrent` times 64 MiB must fit in the service's memory limit with room
  for the Haskell heap; see the comment in the file.
- Refusals are logged as **counts only** (`Api.Refusals`): one line on stderr (journald) at most every
  60 seconds, such as `whorlytail-server: requests refused since 2026-12-02T10:00:00Z: logIn.perClient=12
  logIn.perUsername=3 passwordHashing=1 cfConnectingIp.believed=40`. The counts are per limit, using
  the config file's names, plus how often `CF-Connecting-IP` was believed, missing on loopback, or
  ignored; no address, name or anything else about the caller is kept or written. Nothing runs in
  the background, so the counts are written by the first refusal after the interval, and the last
  few refusals of a burst wait for the next one.

## What this does not cover

- Credential stuffing from many addresses, each under its limit, against many names: the
  per-name limit caps each name, and nothing else slows a distributed guesser. Mitigations
  would be breached-password checks at sign-up, or a challenge, and are separate work.
- Distributed credential stuffing across many addresses. Self-serve recovery with a verified
  email is documented in [password-reset.md](password-reset.md); those commands are rate limited
  as in the table above. The operator CLI `reset-password` still runs outside the HTTP process.
- Which log-ins to tell the user about (new device, many failures).
