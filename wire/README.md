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

## Checks against the real server

The server's test suite sends every `CommandRequest` and `QueryRequest` sample in
`wire/fixtures/requests.json` to the real application, in file order, and fails if
one is refused as malformed.

## Fixtures

`wire/fixtures/` holds request and response samples. `wire/check-fixtures.mjs`
validates those samples, representative stub payloads, and, when `web/` is
present, the web protocol body builders against the golden schemas.
`cd wire && npm ci && npm run check-fixtures` runs that check. CI's wire
fixtures job runs the same command.

## Web client types

`web/src/protocol/schema.generated.ts` holds one closed zod codec and one type
for each golden schema. After a schema change, regenerate it:

```sh
cd web && npm run protocol
```

The web unit tests fail when that file does not match `wire/schema`, and they
decode and encode every fixture through it.
