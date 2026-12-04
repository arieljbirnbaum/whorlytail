# Conditional requests

Resource reads and working-data writes carry a `version` in the JSON body of `POST /query` and
`POST /rpc`. Every response keeps `Cache-Control: no-store`. The routes do not gain a GET
resource, and the server does not read or send `If-None-Match`, `If-Match`, or `ETag`.

## The version field

A read that omits `version`, or sends one other than the current version, answers 200 with
`version` and `result`. A read whose `version` is current answers 200 with `version` and without
`result`. 304 is not a status these routes use.

`goals`, `blocks`, `parents`, and the plan list are arrays, so the response is an object. The
profile uses the same object. `result` is the representation: the array, or for the profile the
object with `username` and `timeZone`.

```json
{"backlog": {"plan": "whorlytail://ada@whorlytail.test/plan/…", "query": "goals", "version": 7}}
```

```json
{"version": 8, "result": []}
```

```json
{"version": 7}
```

The second body is a miss or a read that sent no version. The third is a match. A `version` that
is present and not a non-negative integer is a malformed request. One the server has never issued
is a miss and carries `result`.

The field name is `version` on every versioned read and write. The number is not one counter. A
backlog query carries that plan's log sequence. The plan list and the profile carry the account
revision. A client compares a version only with the resource it came from.

## Two kinds of command

`signUp`, `logIn`, `logOut`, and `changePassword` need the server to confirm them before they
take effect. They carry no idempotency key and no expected version. Their responses stay as they
are: a session token, a cookie, or `{"accepted": null}`.

Working data can be edited locally and synced later. Those commands carry an `idempotencyKey`
and the `version` the client planned against: the backlog commands, `createPlan`, `renamePlan`,
`setPlanTimeZone`, `clearPlanTimeZone`, and profile `setTimeZone`. Both fields are required. The
key is an opaque string of 1 to 128 Unicode code points. A missing key, a missing `version`, or a
`version` that is not a non-negative integer is a malformed request, and the command is not
applied.

The server looks up the key before it compares versions.

- A key already stored for an accepted command returns that command's original result, including
  the version stored with it. The server does not append and does not apply the new body, even
  when the `version` in the repeat is not the current one.
- A new key whose `version` is not the current one answers 412
  `{"error": {"versionMismatch": {"version": <current>}}}` and does not append. The key is not
  stored.
- An accepted command stores the key with the version it produced and answers
  `{"accepted": null, "version": <that version>}`.
- A refused command is not stored, so its key is not stored. A later repeat is decided again
  against the current state. The client rebases its queued changes on the latest state before
  that retry, and tells the user when a change no longer applies. The server does not remember
  refusals. The refusal body carries the current `version`, which did not move.

Backlog keys are stored on the plan's `command_log` entry (`idempotency_key`), unique in that
plan's log. The lookup, the version check, the decision, and the append share one transaction.
The stored result of an accepted backlog command is the acceptance and that entry's sequence.

Account-level working-data commands are not in a command log. Their keys are rows in
`command_receipts` in the accounts database, one per account and key, holding the account
revision the command produced. The original result is the acceptance and that revision.

## The plan log

Each plan database has an append-only `command_log`. `sequence` is
`INTEGER PRIMARY KEY AUTOINCREMENT`. Triggers reject `UPDATE` and `DELETE`, so a sequence is not
reused. The first appended command is sequence 1. An empty log has no row, and its version is 0.

`goals`, `blocks`, and `parents` of that plan carry this sequence. It moves when a command is
appended. `setGoal`, `removeGoal`, `removeDependencyEdge`, and `unsetParent` are appended even
when the maps are unchanged. An accepted `setState`, `setParent`, or `addDependencyEdge` is
appended too, including `setState` to the status the goal already has. A missing goal on those
three is refused and leaves the log alone.

`PRAGMA user_version` on the plan database is the schema migration version. It is not this
number. The query encoders walk `Map` and `Set` in key order, and goal URIs are built from the
account name and the configured server name, so a backlog query is a pure function of the replay.
A session touch updates `last_seen` and does not change the sequence.

## The account revision

The plan list and the profile share one integer, `accounts.revision`. A new account is revision
0. Both reads carry it in `version`.

The revision moves when a plan row is inserted, when a plan is renamed, and when a plan or
account zone is set. It moves when a plan is deleted from an account that remains. Creating a
plan the account already has, with the same name, is accepted and does not move the revision: the
plan was already there. A refused command does not move it. A session touch does not move it.
`changePassword` does not move it.

One revision covers both resources. A plan-zone change makes a conditional profile read miss. An
account-zone change makes a conditional plan-list read miss.

This integer is not a plan's `command_log.sequence`, and it is not the accounts database's
`PRAGMA user_version`.

## Cache-Control

`Api.Handlers.noStore` sets `Cache-Control: no-store` on every response, including resource
reads, errors, and the CORS preflight. [sessions.md](sessions.md) records it against the OWASP
Session Management Cheat Sheet. The version is for the copy the client keeps. A cached POST
response is not reused for a later POST (RFC 9110 §9.3.3); RFC 9111 keys a cache entry by method
and target URI, and the body is not part of the key.

## Not covered

- `Clear-Site-Data` on `logOut`, which the OWASP caching section also mentions.
- Returning the operations after a sequence.
- A version per goal.
