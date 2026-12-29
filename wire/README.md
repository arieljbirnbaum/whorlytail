# Wire schema

Haskell autodocodec owns the HTTP wire grammar. This directory holds the sealed
JSON Schema export and the fixtures that keep the web client and Playwright stub
honest against it.

## Golden schemas

`wire/schema/*.json` is produced by:

```sh
cabal run whorlytail-wire-schema -- wire/schema
```

CI regenerates the tree and fails when it drifts (`scripts/check-wire-schema.sh`).

## Account rules

`wire/account-rules.json` holds what a username, a new password and an email address may
be, as JSON Schema keywords, so that a client can check a form before it sends it. The
request schemas leave these fields as plain strings, because the server answers a broken
rule with its own rejection, not as a malformed request. The file comes from
`Whorlytail.AccountRules`, which the server applies, and the same CI check covers it:

```sh
cabal run whorlytail-wire-schema -- --account-rules wire/account-rules.json
```

`wire/fixtures/account-rules.json` holds samples with the rejection that each one gets
(`null` when it is accepted). The server's test suite, the fixture check and the web unit
tests all judge them.

## Checks against the real server

The server's test suite sends every `CommandRequest` and `QueryRequest` sample in
`wire/fixtures/requests.json` to the real application, in file order with `deletePlan`
after the queries, and fails if
one is refused as malformed. It also sends each one with every field in turn removed,
given the wrong type, or joined by an unknown field, and fails unless the server
refuses exactly what the published codecs refuse. `wire/fixtures/refused.json` holds
samples that the server, the schemas and the web client must all refuse.

A date's `pattern` describes what the server writes, for the years 0000 to 9999. When
it reads a date the server also takes a decimal comma, and an instant without its `Z`.

`wire/fixtures/backlog-commands.json` holds command vectors: a plan before, a list
of commands, what each one is rejected with (`null` when it is accepted), and the
plan after. They fix the rules of `applyBacklogCommand` in Haskell, for any client
that applies commands before the server answers. To add a vector, write its `name`,
`before` and commands, with `rejected` as `null` and `after` as an empty plan, and
let the server fill in the answers:

```sh
WHORLYTAIL_WRITE_VECTORS=1 cabal test whorlytail-server-test
```

Then read the diff. Without the variable, the suite fails when an answer differs.

## Fixtures

`wire/fixtures/` holds request and response samples. `wire/check-fixtures.mjs`
validates those samples, the command vectors, representative stub payloads, and, when `web/` is
present, the web protocol body builders against the golden schemas.
`cd wire && npm ci && npm run check-fixtures` runs that check. CI's wire
fixtures job runs the same command.

## Web client types

`web/src/protocol/schema.generated.ts` holds one closed zod codec and one type
for each golden schema, and `web/src/session/accountRules.generated.ts` the account rules.
After a change to either, regenerate them:

```sh
cd web && npm run protocol
```

The web unit tests fail when those files do not match `wire/`. They decode
and encode every fixture through it, and run every command vector through the
client's own `applyBacklogCommand`.

`web/scripts/generate-protocol.mjs` exists because no published generator gives both
a runtime check and a type for these schemas. `json-schema-to-zod` 2.8 writes every
`oneOf` as `z.any()` with a refinement, so commands, dates and errors lose their
types. `z.fromJSONSchema` checks values but has no static type.
`json-schema-to-typescript` writes types only, which would have to be cast onto a
separate check. The script handles the few schema forms that the export uses and stops
at any other.
