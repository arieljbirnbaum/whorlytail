# Conditional requests

For review, from AIL-97. The server does not send a validator and does not read
`If-None-Match` or `If-Match`. This note records what the code does today, the options, and a
recommendation. The choices in [Open choices](#open-choices) are not decided. No protocol change
is in this note.

## Recommendation in brief

Keep `POST /query` and `POST /rpc`. When a validator is added, make it the plan's
`command_log.sequence` (0 when the log is empty) and carry it in the JSON body. A read whose
version still matches answers 200 and omits the representation. These routes stay on 200 for
that case.

Leave writes unconditional until an offline outbox needs a lost-update check. Keep
`Cache-Control: no-store` on every response. Limit the first slice to backlog queries and, for the
cursor an outbox advances, backlog command results. Plan lists and the profile have no log
sequence.

That is a recommendation. The transport, the validator, write preconditions, and `no-store` are
open below, and the code is unchanged until one transport is chosen.

## What the code does today

### Reads and writes share two POST routes

`Api.Routes` exposes `POST /rpc` and `POST /query`. The body is one JSON object with one key,
and that key selects the handler (`account`, `logOut`, `plans`, `profile`, `backlog`). Which
plan, and which backlog query or command, is a field inside that object. Nothing in the URI
distinguishes one plan, goal, or query from another.

Backlog query results are JSON arrays (`goals`, `blocks`, `parents`, `nextGoals`,
`finishedWithUnfinishedChild`). The plan list is a JSON array. The profile query is an object,
`username` and `timeZone`. An accepted command is `{"accepted": null}`. A bearer session is
`{"session": "<token>"}`. A cookie session is `{"accepted": null}` plus `Set-Cookie`. The set of
backlog queries is separate from versioning: a version belongs to the plan log, whichever
projections the API still serves.

`PostedBody` records the content type, the bytes, the peer address, `CF-Connecting-IP`, and
`Origin`. It does not record conditional headers. The JSON parsers read the fields they know and
ignore the rest, so a `version` field in a body would be dropped today.

CORS allows `POST` with `Content-Type` and `Authorization`, and exposes `Retry-After`
(`Api.Cors`). A browser script cannot send `If-None-Match` or `If-Match`, and cannot read an
`ETag`, until those lists change.

### Every response is `no-store`

`Api.Handlers.noStore` wraps the whole application, outside CORS, and sets
`Cache-Control: no-store` on every response, including errors and the CORS preflight.
`responsesAreNotCached` checks a log-in, a profile read, a 401, and a 404.
[sessions.md](sessions.md) records it against the OWASP Session Management Cheat Sheet.

The cheat sheet's "Web Content Caching" section asks for `no-store` on responses that contain
session identifiers or sensitive session data, and it distinguishes that from `no-cache` (a cache
may store the response and must revalidate it before reuse). Responses that carry a session
identifier today:

- `signUp` and `logIn` with `deliverSessionAs: "token"` put the token in the body.
- `signUp` and `logIn` with `deliverSessionAs: "cookie"` put it in `Set-Cookie`. The body is
  `{"accepted": null}`.
- `changePassword` returns a new token in the body or a new cookie, matching how the caller
  signed in.
- `logOut` of a cookie session sends the clearing `Set-Cookie`.

Plan, profile, and backlog bodies are that account's data. They do not carry a token. They are
still private data exchanged inside the session, which is the data the same OWASP section is
written about.

### The plan log is a cursor the client never sees

Each plan database has an append-only `command_log`. `sequence` is
`INTEGER PRIMARY KEY AUTOINCREMENT`. Triggers reject `UPDATE` and `DELETE`, so a sequence is never
reused or moved backwards. The first appended command is sequence 1. An empty log has no row.

`BacklogStore.executeCommand` loads the replay, decides, and appends in one immediate transaction.
A refused command (`applyBacklogCommand` returns `Nothing`) is not appended. `BacklogCommand.total`
always returns a backlog, so `setGoal`, `removeGoal`, `removeDependencyEdge`, and `unsetParent`
are appended even when the maps are unchanged (the goal is already absent, the edge is already
absent, the payload is the same). An accepted refusable command is appended too, including
`setState` to the status the goal already has. A missing goal on `setState`, `setParent`, or
`addDependencyEdge` is refused and leaves the log alone.

`LoadedBacklog` is the replayed backlog and an optional snapshot fault. It does not include the
sequence. `executeCommand` returns the command's own result. `MAX(sequence)` is read when choosing
or repairing a snapshot, and the value is not returned to the client. Query handlers encode the
projection and stop.

`PRAGMA user_version` on the plan database and on the accounts database is the schema migration
version. It is not a resource version.

The query encoders walk `Map` and `Set` in key order, and goal URIs are built from the account
name and the configured server name (`Api.Uri`). For a given account and deployment those are
fixed, so the bytes of a backlog query are a pure function of the replayed backlog. A session
touch updates `last_seen` and does not change those bytes.

### Plans and the profile have no such cursor

`listPlans` reads `plans` in the accounts database (`id`, `name`, `created_at`, `time_zone`) and
fills `effectiveTimeZone` from the account zone and the plan override. There is no revision
column. Renaming, creating, or changing either zone changes the list, and an account-zone change
changes every plan's `effectiveTimeZone` without writing the plan row.

The profile query reads `username` and `time_zone` from the session lookup, which joins
`accounts`. `setTimeZone` updates the account row. `last_seen` does not appear in the body.

## What HTTP allows on this API

Three rules in RFC 9110 decide which of the ticket's mechanisms fit `POST /query`.

- **304 is not a POST response.** Section 9.3.3 lists 304 (Not Modified) among the status codes a
  `POST` response does not use. Section 13.1.2 says an `If-None-Match` that matches is 304 only
  for `GET` and `HEAD`. For every other method the same match is 412 (Precondition Failed), and
  the method is not performed.
- **A cached POST response is not reused for a later POST.** The same section: a `POST` response is
  cacheable only with explicit freshness and a `Content-Location` equal to the POST URI, and a
  cache may reuse it for a later `GET` or `HEAD`. A later `POST` is not satisfied from a cached
  `POST`. RFC 9111
  keys a cache entry by method and target URI, plus `Vary` header fields. The body is not part of
  the key.
- **One URI cannot share one strong tag across different bodies.** A validator shared by two
  representations of the same resource at the same time is weak, unless the representation data is
  identical (RFC 9110 §8.8.1). `If-Match` compares entity tags strongly. `goals` and `blocks` of
  one plan are different bytes selected by the body, under one URI.

`private, no-cache` on `POST /query` therefore does not give a browser a conditional revalidation
of the next query. A cache that stored one response would be storing a single representation for
every query of every plan. The client that needs a validator is the offline client, which stores
the resource in its own data. `Cache-Control` does not govern that store, so `no-store` and a
validator can coexist.

A log sequence still qualifies as a strong validator of one resource once that resource has its
own identity. RFC 9110 defines a strong validator as metadata that changes whenever the
representation bytes of a 200 would change. It may also change when the bytes do not. The
sequence does the first, because a command that changes the backlog is appended. It also does the
second, because an accepted command that leaves the maps equal is still appended. The same number
can be the validator of several resources at once; the spec allows that across resources. Across
two different representations of one URI, a shared tag is weak.

A collision-resistant hash of the encoded body is the other strong validator RFC 9110 names. It
stays still when a no-op is appended and when a command does not affect that projection. It is the
wrong lost-update token for a command planned against the whole plan: the `goals` hash can match
after another client has changed `blocks`. The sequence cannot repeat and it only moves forward,
which is the cursor an outbox needs. A hash does not order two states.

## Options

### Where the version travels

**A JSON field on the existing POST.** The client sends the version it has inside the same object
that names the query or command. A match answers 200 with the version and without the
representation. A miss, or a request that sends no version, answers 200 with both. 412 stays
available for a write precondition. No CORS change. Backlog queries and the plan list are arrays,
so the field needs a wrapper object around the current body. This repository has no client that
parses those arrays; the site has no script ([cookie-sessions.md](cookie-sessions.md)). A client
outside the repository that already reads the arrays would have to change with the wrapper, so the
wrapper stays part of the open transport choice. Illustrative shape, not a contract:

```json
{"backlog": {"plan": "whorlytail://ada@whorlytail.test/plan/…", "query": "goals", "version": 7}}
```

```json
{"version": 7, "result": []}
```

```json
{"version": 7}
```

The second body is a miss or an unconditional read. The third is a match. Any version that is not
the current sequence, including one the server has never issued, is a miss and carries `result`.

**`ETag`, `If-None-Match`, and `If-Match` on the existing POST.** The arrays can stay arrays. A
matching `If-None-Match` on `POST` is 412, not 304, so "unchanged" and "write precondition failed"
would be the same status unless the server ignored the RFC and sent 304 anyway. The tag would
name a representation of `/query`, and the selection of which representation is in the body.
`If-Match` on `POST /rpc` is the mechanism RFC 9110 describes for lost updates, and it does use
412. CORS would have to allow the request headers and expose `ETag`.

**A GET (or HEAD) per resource, POST kept for commands.** `If-None-Match` then answers 304, and
`If-Match` on the command POST answers 412, both as specified. Each resource has its own URI, so
one sequence can be a strong tag for that URI. Cache use also needs `private` (the body is one
account's), `Vary` on `Authorization` and `Cookie`, and a decision to store the body at all.
CORS would allow `GET`. This is the option that makes a browser HTTP cache work. It is a second
way to name every resource the JSON body already names.

### What the number is

**The log sequence.** One integer per plan, already stored, monotonic, shared by every projection.
An empty log is 0. The cost is a full body when the log moved and that projection did not, or when
the appended command was a no-op.

**A hash of that response's bytes.** Quiet when the projection is unchanged. A second scheme next
to the sequence, and the wrong precondition for a command that was planned against the whole
backlog. Plans and the profile could use a hash without a migration, because they have no log.

**Both.** The sequence for commands and for "did this plan move", the hash for "are these bytes
the ones I stored". Two validators for clients to store, for a gain that matters once projections
are large.

### Writes

**Unconditional, as today.** The command runs against the latest replay. The backlog rules accept
or refuse it. Two clients can each change a different goal and both succeed. Two `setState`s of
one goal: the later one wins. A retry of a total command whose 200 was lost appends another log
entry even when the backlog looks the same.

**A precondition on the same sequence.** The command is applied only when the log is still at the
version the client read. Otherwise 412, a typed JSON error in the style of `Api.Errors`, and no
append. That is the lost-update check an outbox wants when it must rebase. It also rejects a
command that the backlog would still have accepted, including after another client's no-op append.
RFC 9110 allows a 2xx instead of 412 when the requested change has already been applied. The
server cannot see that from the log: a repeated `setGoal` is another entry, not a recognised
retry. Recognising a retry is an idempotency key, which is a separate mechanism.

### `Cache-Control`

**Keep `no-store` on every response.** Token responses and private reads stay out of HTTP caches.
Validators still work for a client that stores the body itself. This is what the server does today.

**`no-store` where a token or `Set-Cookie` is present, and `private, no-cache` on resource reads.**
This is the split the ticket suggests. Token responses here include `changePassword` and cookie
`signUp` / `logIn`, not only the two commands named in the ticket, and cookie `logOut` sends
`Set-Cookie` as well. On `POST /query` the weaker policy does not enable conditional POST, and it
allows a private cache to store backlog, plan, and profile JSON. Those bodies are the sensitive
session data the OWASP section tells the server not to store.

**Keep `no-store` until a GET exists, then decide per GET.** The POST API stays as it is. A later
GET can be `private, no-cache` with an `ETag` if Ariel wants the browser cache to hold that
resource.

## Recommendation

1. Transport is a JSON version on the current POST routes (the first option above). 304 is not
   used. 412 is reserved for a write precondition, so an unchanged read stays 200.
2. The version is `command_log.sequence`, and 0 when `command_log` has no row. It is the same
   number on every backlog query of that plan. Command results carry it too: the new sequence when
   the command was appended, the current sequence when it was refused. The check, when writes grow
   a precondition, belongs in the same transaction as the load and the append.
3. Query arrays and the plan list, if the plan list ever gains a version, move under a wrapper
   object. The illustrative fields are `version` and `result`. Names are part of the open
   transport choice. Profile is already an object; it stays as it is while it has no version.
4. Writes stay unconditional in the first slice. The sequence on the command result is only a
   cursor. When a precondition is added, a mismatch does not append, and the status is 412 with a
   typed error. Idempotency keys for a lost 200 are out of scope here.
5. `Cache-Control` stays `no-store` on every response, set where it is set today.
6. The first slice is the backlog. Plan lists and the profile stay full unconditional bodies until
   they have a stored revision. A hash invented only for them would be a second scheme.

## Open choices

These are the choices the recommendation does not settle.

1. **Transport.** JSON version on `POST` (recommended), conditional headers on `POST`, or a `GET`
   per resource with real `ETag`s. This choice blocks implementation. The route does not read
   conditional headers, several query bodies are arrays, and 304 is not a legal `POST` status, so
   there is no ETag behaviour that avoids the choice. Within the JSON option: the wrapper, the
   field names, and the match body (version only, as illustrated).
2. **Validator.** Log sequence (recommended), a hash of the response bytes, or both. The sequence
   moves on an accepted command that leaves the backlog equal; a hash of one projection does not, and
   it ignores changes to the rest of the plan.
3. **Write precondition.** Defer (recommended), or require the client's sequence and answer 412
   on mismatch. The further question, if it is added: whether a change the server believes has
   already happened is 2xx instead of 412. The log does not record that by itself.
4. **`Cache-Control`.** Keep `no-store` everywhere (recommended), or `no-store` on token and
   `Set-Cookie` responses and `private, no-cache` on reads. Keeping `no-store` does not block a
   validator. Dropping it on reads is a separate product choice about the browser cache.
5. **Which resources.** Backlog first (recommended). Whether the plan list and the profile wait
   for a real revision or take a content hash earlier.

## Not changed

No handler, header, status, or response shape was changed. `no-store` is still set on every
response. Adding a validator would have to choose item 1, and the number it sends would have to
choose item 2. Deferring the write precondition and keeping `no-store` leaves both of those in
front of the code.

## Not covered

- An idempotency key for a command whose success response was lost.
- `Clear-Site-Data` on `logOut`, which the current OWASP caching section also mentions.
- Returning the operations after a sequence, which the same cursor would page through.
- A version per goal.
