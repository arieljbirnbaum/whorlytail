# Whorlytail core

Haskell library for Whorlytail's backlog and plan domain (`src/Whorlytail/`). The Lean
spec in `../spec/` is the reference; this package is the executable implementation the
server and the differential suite use.

How the core maps to the Lean spec, and how the differential suite ties them together:
[spec-conformance.md](../docs/design/spec-conformance.md).

## Build

From the repository root (where `cabal.project` lives):

```sh
cabal build whorlytail-core
cabal test whorlytail-core-test
```

API docs:

```sh
cabal haddock whorlytail-core --open
```

## Differential suite

`test-differential/` compares the core against `whorlytail-ref`. Build the reference first
(`lake build` in `../spec/`), then from the repository root:

```sh
cabal test whorlytail-core-differential
```

The suite looks for `$WHORLYTAIL_REF`, then `../spec/.lake/build/bin/whorlytail-ref`.
Without it, the suite skips and passes unless `WHORLYTAIL_REF_REQUIRED` is set.
