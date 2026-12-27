# Interface shape

How JSON and domain records are shaped on this branch, and why.

## Exact match at every level

A value is valid only when it matches the declared schema exactly. Extra fields are
invalid; missing fields are invalid. That rule is recursive: nested objects are closed
records too. Flatness is not required for this — a structured grammar is still exact.

## Meaningful composites are nested records

If a group of fields is one concept in the domain, it is one nested record on the wire
and in the client types. Do not flatten those fields onto the parent object.

`DependencyEdge` is `{ blocker, blocked }`. Live dependency commands carry that record as
`edge`, the same shape used in `blocks` lists and `dependencyCycle` witnesses:

```json
{
  "command": "addDependencyEdge",
  "edge": { "blocker": "…", "blocked": "…" }
}
```

Flattening the endpoints onto the command (`"blocker"` / `"blocked"` next to
`"command"`) makes a command accidentally a structural edge. Accidental structural
compatibility between distinct concepts is a misfeature, not uniformity. Live `POST /rpc`
rejects that flat form; the append-only command log still replays it so older plan databases
keep loading.

The same rule applies when introducing other relation-valued commands: nest the
relation record; reuse the list/witness edge shape where the endpoints are the same
concept.

## Domain and wire share intentional shapes

Where domain and protocol talk about the same thing, they use the same nesting. Mapping
at the boundary is for encoding details (URIs, version envelopes), not for undoing
record structure that the domain already got right.

## Command dispatch

Discriminated commands are handled with exhaustive pattern matching (`ts-pattern`'s
`match(…).exhaustive()` in the web client). Adding a variant should fail to compile
until every apply/encode path names it.

## Haskell owns the wire schema (alpha)

For alpha, the HTTP wire grammar is defined in Haskell with **autodocodec**
(`Whorlytail.Wire` and its submodules). That is the source of JSON Schema for
shared consumers.

`cabal run whorlytail-wire-schema -- wire/schema` writes the sealed JSON Schema for
every wire type. The golden tree under `wire/schema/` is checked in CI
(`scripts/check-wire-schema.sh`). Client and stub samples under `wire/fixtures/`
are validated against those schemas (`wire/check-fixtures.mjs`).

Whole bodies are exported too: `QueryRequest`, `CommandRequest`, and one `…Read` per
resource. No exported position is left unspecified, so a consumer never has to restate
a shape by hand.

A client that applies backlog commands before the server answers also needs the rules
behind the shapes. `wire/fixtures/backlog-commands.json` records what the Haskell
implementation does with a list of commands, and every other implementation runs it.

**Pitfall:** stock autodocodec object codecs ignore unknown fields and do not emit
`additionalProperties: false` ([autodocodec#64](https://github.com/NorfairKing/autodocodec/issues/64)).
Every closed wire object must therefore:

1. declare an explicit key whitelist,
2. decode with `parseJSONClosedVia` / `parseJSONClosedViaCodec` (rejects extras),
3. publish schema through `jsonSchemaSealedViaCodec` (seals `additionalProperties: false`
   on generated object schemas).

Do not use bare `parseJSONViaCodec` for request or snapshot objects. Types on other
sides (Zod, Kotlin, …) should be derived from the sealed schema, not hand-duplicated.
