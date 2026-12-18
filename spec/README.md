# Whorlytail spec

Lean 4 formalization of Whorlytail's backlog and plan domain (`WhorlytailSpec/`), a
concrete reference interpreter (`WhorlytailReference/`), and the `whorlytail-ref`
executable that the Haskell differential suite drives.

How the Lean spec and the Haskell core relate, what each operation maps to, and how
the differential tests check them:
[spec-conformance.md](../docs/design/spec-conformance.md).

## Build

From this directory:

```sh
lake build
```

That builds the libraries and writes `whorlytail-ref` to `.lake/build/bin/whorlytail-ref`.
