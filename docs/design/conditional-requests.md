# Conditional requests

Resource reads and backlog writes carry a version in the JSON body of `POST /query` and
`POST /rpc`. The server does not implement this yet. An expected-sequence check on writes is the
one choice still open, at the end.

## The version field

The version is a JSON field on the existing routes. Reads stay `POST /query`. Writes stay
`POST /rpc`. The server does not add a GET resource for each query, and it does not read or send
`If-None-Match`, `If-Match`, or `ETag`.

A read that omits `version`, or sends a `version` other than the current one, answers 200 with
`version` and `result`. A read whose `version` is the current one answers 200 with `version` and
without `result`. 304 is not a status these routes use. RFC 9110 §9.3.3 excludes 304 from POST,
and §13.1.2 makes a matching `If-None-Match` on POST a 412. 412 stays free for a write
precondition.

`goals`, `blocks`, `parents`, and the plan list are JSON arrays today, so the response is an
object with a place for the version. The profile uses the same object. `result` is the
representation the route returns now: the array, or for the profile the object with `username`
and `timeZone`.

```json
{"backlog": {"plan": "whorlytail://ada@whorlytail.test/plan/…", "query": "goals", "version": 7}}
```

```json
{"version": 8, "result": []}
```

```json
{"version": 7}
```

The second body is a miss or a read that sent no version. The third is a match. Any version that
is not the current one, including one the server has never issued, is a miss and carries
`result`.

The same field name is used for every versioned read. The number under it is not one counter.
A backlog query carries that plan's log sequence. The plan list and the profile carry the
account revision. A client compares a version only with the resource it came from.

CORS is unchanged (`Api.Cors`). The version is in the body, which `Content-Type: application/json`
already allows.

## The plan log

Each plan database has an append-only `command_log`. `sequence` is
`INTEGER PRIMARY KEY AUTOINCREMENT`. Triggers reject `UPDATE` and `DELETE`, so a sequence is not
reused. The first appended command is sequence 1. An empty log has no row, and its version is 0.

Every backlog query of that plan (`goals`, `blocks`, `parents`) carries this sequence. It moves
when a command is appended. `BacklogCommand.total` always returns a backlog, so `setGoal`,
`removeGoal`, `removeDependencyEdge`, and `unsetParent` are appended even when the maps are
unchanged. An accepted refusable command is appended too, including `setState` to the status the
goal already has. A missing goal on `setState`, `setParent`, or `addDependencyEdge` is refused
and leaves the log alone, so the version stays.

A backlog command result carries the sequence of what just happened: the new sequence when the
command was appended, the current sequence when it was refused.

`PRAGMA user_version` on the plan database is the schema migration version. It is not this
number. `LoadedBacklog` does not include the sequence today, and query handlers do not return it.

The query encoders walk `Map` and `Set` in key order, and goal URIs are built from the account
name and the configured server name. For a given account and deployment those are fixed, so a
backlog query is a pure function of the replay. A session touch updates `last_seen` and does not
change those bytes or the sequence.

## The account revision

The plan list and the profile share one integer stored on the account. A new account is
revision 0. Both reads carry that integer in `version`.

The revision moves when a plan is created, renamed, or deleted, and when a zone change would
change the plan list or the profile:

- the account zone (`profile` `setTimeZone`), which changes the profile and every plan's
  `effectiveTimeZone`
- a plan zone set or cleared (`setPlanTimeZone`, `clearPlanTimeZone`), which changes that plan
  in the list

A refused command does not move it. A session touch does not move it. `changePassword` does not
move it: the profile body is the username and the zone, and the response is the new session.

One revision covers both resources. A plan-zone change makes a conditional profile read miss. An
account-zone change makes a conditional plan-list read miss.

This integer is not a plan's `command_log.sequence`, and it is not the accounts database's
`PRAGMA user_version`. The accounts database has no revision column today. `listPlans` reads
`id`, `name`, `created_at`, and `time_zone`, and fills `effectiveTimeZone` from the account zone
and the plan override. The profile query reads `username` and `time_zone` from the session
lookup, which joins `accounts`.

A plan or profile command that moves the revision returns the new value. One that does not move
it returns the current value. Token responses (`signUp`, `logIn`, `changePassword`) stay as they
are.

## Idempotency keys

A backlog command carries an idempotency key, an opaque string the client chooses. The server
stores it on the `command_log` entry. The key is unique in that plan's log. The lookup and the
append share the transaction that already loads the replay and decides the command.

A later command with a key already stored in that log returns the original result and does not
append. The original result is the result of that entry, including the sequence of that entry.
The body of the repeat is not applied, including when it differs from the stored command.

A refused command is not a log entry, so its key is not stored. A repeat is decided again
against the current replay.

The key is how a client retries a command whose success response was lost. The log today has no
key column, and a repeat of an accepted total command is appended again.

## Cache-Control

Every response keeps `Cache-Control: no-store`, including resource reads, errors, and the CORS
preflight. `Api.Handlers.noStore` sets it, outside CORS, and
[sessions.md](sessions.md) records it against the OWASP Session Management Cheat Sheet. The
cheat sheet asks for `no-store` on responses that contain session identifiers or sensitive
session data. Token-bearing responses are `signUp` and `logIn` (the token in the body, or in
`Set-Cookie` when delivery is the cookie), `changePassword` (a new token or a new cookie), and
cookie `logOut` (the clearing `Set-Cookie`). Plan, profile, and backlog bodies are that
account's data.

The version is for the copy the client keeps. `no-store` tells an HTTP cache not to keep the
response. A cached POST response is not reused for a later POST in any case (RFC 9110 §9.3.3);
RFC 9111 keys a cache entry by method and target URI, and the body is not part of the key.

## What the code does today

`Api.Routes` exposes `POST /rpc` and `POST /query`. The body is one JSON object with one key
(`account`, `logOut`, `plans`, `profile`, `backlog`). The plan, the query, and the command are
fields of that object. `PostedBody` records the content type, the bytes, the peer address,
`CF-Connecting-IP`, and `Origin`. The JSON parsers read the fields they know and ignore the
rest, so a `version` or an idempotency key in a body is dropped.

An accepted command is `{"accepted": null}`. A bearer session is `{"session": "<token>"}`. A
cookie session is `{"accepted": null}` plus `Set-Cookie`. `responsesAreNotCached` checks
`no-store` on a log-in, a profile read, a 401, and a 404.

## Still open

An expected-sequence precondition on a backlog command. The client would name the sequence it
planned the command against. The server would apply the command only when the log is still at
that sequence, in the same transaction as the load and the append. Otherwise 412, a typed JSON
error, and no append.

That check is about a lost update: a command planned against an older log, including a log that
another client has extended. It also rejects a retry of the client's own command after that
command has landed and the response was lost, because the log is no longer at the sequence the
client sent. The idempotency key is the retry. The expected sequence is a separate choice, and
this design does not include it.

## Not covered

- `Clear-Site-Data` on `logOut`, which the OWASP caching section also mentions.
- Returning the operations after a sequence.
- A version per goal.
