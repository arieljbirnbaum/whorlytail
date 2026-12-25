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

## Fixtures

`wire/fixtures/` holds request and response samples. `wire/check-fixtures.mjs`
validates those samples, representative stub payloads, and, when `web/` is
present, the web protocol body builders against the golden schemas.
`cd wire && npm ci && npm run check-fixtures` runs that check. CI's wire
fixtures job runs the same command.
