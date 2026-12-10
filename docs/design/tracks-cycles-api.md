# Tracks, cycles, and schedule (API sketch)

Sketch for First Alpha. Decisions of 2026-12-10 unless marked open.
Structural source of truth: Lean `Plan` / `Track` / `Cycle` in `spec/WhorlytailSpec/`.
Wire ownership and nesting rules: [interface-shape.md](interface-shape.md).
UX that needs this surface: [doing-screen.md](doing-screen.md).
Gap inventory today: [spec-conformance.md](spec-conformance.md).

This document proposes the HTTP shape. It is not yet implemented.

## Domain (alpha)

A plan holds:

| Part | Meaning |
| --- | --- |
| Backlog | Goals, acyclic `blocks`, parent links (already shipped) |
| Tracks | Ordered list of tracks; each track holds cycles |
| Schedule | Partial map from goal → one cycle that exists on some track |

A **cycle** is a half-open interval `[startTime, endTime)` of instants with `startTime < endTime`.
Cycles on one track do not overlap. At most one cycle on a track contains a given instant
(`cycleAt?` in the spec).

A goal is scheduled into **at most one** cycle, and only into a cycle that exists. Removing a
cycle clears schedules that pointed at it. Removing a track clears schedules into that track's
cycles and reindexes nothing on the wire (tracks use stable ids; see below). Removing a goal
clears its schedule.

Display readings (current cycle, bands, strain, punting as a gesture) stay client-side.
The server keeps structure well-formed; it does not invent “current cycle” as stored state.

## Identifiers and URIs

Goals already use plan-scoped UUIDs:

```text
whorlytail://{user}@{server}/plan/{planId}/goal/{goalId}
```

**Proposal:** tracks and cycles also get stable UUIDs (client-supplied on create, same pattern as
goals and plans), not list indices.

```text
whorlytail://{user}@{server}/plan/{planId}/track/{trackId}
whorlytail://{user}@{server}/plan/{planId}/track/{trackId}/cycle/{cycleId}
```

Rationale: the Lean `Plan` addresses tracks by `Fin` index, which is fragile across concurrent
edits and awkward as a URI. Cycles already have uids in the spec. Stable track ids keep schedule
links and command arguments addressable the same way goals are. Order of tracks is the order of
the `tracks` query array (and of `addTrack`'s optional placement — open).

Cycle URIs nest under their track so a cycle id is not global across tracks on the plan.

## Instant encoding on the wire

Cycle bounds are **instants** (linear order). The core already has `DateTime` (`Fixed` / `Wall`)
in [time-zones.md](time-zones.md), but nothing yet publishes dates on the backlog wire.

**Proposal for alpha cycle bounds:** each bound is a closed object

```json
{ "instant": "2026-12-15T09:00:00Z" }
```

where `instant` is an RFC 3339 UTC timestamp. Comparison uses that UTC order. Display in the
player's effective plan zone is a client concern. Wall-clock / zone-carrying `DateTime` for
bounds is deferred (open).

## Request envelope

Keep the existing plan-addressed kind `"backlog"` for alpha. Renaming the kind to `"plan"` would
match Lean naming but break every client; treat rename as post-alpha.

Reads (`POST /query`) and writes (`POST /rpc`) keep `plan`, `version`, and for writes
`idempotencyKey`, exactly as in [conditional-requests.md](conditional-requests.md). Track and
schedule mutations append to the **same** plan `command_log` and advance the same sequence that
`goals` / `blocks` / `parents` already share.

```json
{"backlog": {"plan": "whorlytail://ada@whorlytail.test/plan/…", "query": "tracks", "version": 7}}
```

```json
{
  "backlog": {
    "plan": "whorlytail://ada@whorlytail.test/plan/…",
    "command": "addTrack",
    "track": "whorlytail://ada@whorlytail.test/plan/…/track/…",
    "title": "Personal",
    "idempotencyKey": "…",
    "version": 7
  }
}
```

## Nested composites

| Concept | Wire record | Used by |
| --- | --- | --- |
| Cycle interval | `interval: { startTime, endTime }` | cycle commands, `tracks` query entries |
| Instant bound | `startTime` / `endTime`: `{ instant }` | inside `interval` |
| Schedule placement | `placement: { goal, track, cycle }` | `setSchedule`; mirrors schedule query rows |

Do not flatten `startTime` / `endTime` onto the command beside `command`, and do not flatten
`goal` / `track` / `cycle` onto `setSchedule` as siblings of `command` without a nesting
wrapper — same rule as `edge` on dependency commands.

## Queries

Extend `parseBacklogQuery` with two tags (same allow-list style as `goals` / `blocks` /
`parents`):

### `tracks`

Result: array of tracks in display order. Each track nests its cycles (unordered or ordered by
`startTime` — propose ordered by `startTime` ascending).

```json
{
  "version": 8,
  "result": [
    {
      "track": "whorlytail://…/track/…",
      "title": "Personal",
      "cycles": [
        {
          "cycle": "whorlytail://…/track/…/cycle/…",
          "interval": {
            "startTime": { "instant": "2026-12-08T00:00:00Z" },
            "endTime": { "instant": "2026-12-15T00:00:00Z" }
          }
        }
      ]
    }
  ]
}
```

Closed keys: track object `{ track, title, cycles }`; cycle object `{ cycle, interval }`;
interval `{ startTime, endTime }`; bound `{ instant }`.

### `schedule`

Result: array of placements (goals with no schedule omitted).

```json
{
  "version": 8,
  "result": [
    {
      "goal": "whorlytail://…/goal/…",
      "track": "whorlytail://…/track/…",
      "cycle": "whorlytail://…/track/…/cycle/…"
    }
  ]
}
```

Closed keys per row: `{ goal, track, cycle }`. The cycle URI already implies the track; `track`
is repeated so the row is a self-contained placement record and matches `setSchedule`'s
`placement` shape (open: drop redundant `track` from the query row if Ariel prefers thinner
arrays).

No `cycleAt` query in alpha: the client has instants and the track list.

## Commands

All live under `"backlog"` with closed key allow-lists. Haskell owns codecs via autodocodec;
decode with closed parsers; publish sealed schema.

### Tracks

| Command | Fields | Behaviour |
| --- | --- | --- |
| `addTrack` | `track`, `title` | Fresh track id; empty cycles; append to end of track order |
| `removeTrack` | `track` | Idempotent if missing; clears schedules into its cycles |
| `renameTrack` | `track`, `title` | Refuses if track missing |

Lean's `addTrack` takes an insert index; alpha proposes append-only create. Reorder is open.

### Cycles

| Command | Fields | Behaviour |
| --- | --- | --- |
| `addCycle` | `track`, `cycle`, `interval` | Fresh cycle on that track; refuse overlap or bad interval |
| `removeCycle` | `track`, `cycle` | Idempotent if missing; clears schedules into it |
| `setCycleInterval` | `track`, `cycle`, `interval` | Replace bounds; refuse overlap / bad interval / missing |

```json
{
  "command": "addCycle",
  "track": "whorlytail://…/track/…",
  "cycle": "whorlytail://…/track/…/cycle/…",
  "interval": {
    "startTime": { "instant": "2026-12-15T00:00:00Z" },
    "endTime": { "instant": "2026-12-22T00:00:00Z" }
  }
}
```

`cycle` must nest under the given `track` in its URI (mismatch → malformed or refusal — open
which).

### Schedule

| Command | Fields | Behaviour |
| --- | --- | --- |
| `setSchedule` | `placement` | Goal and cycle must exist; cycle on that track; overwrites prior placement |
| `unsetSchedule` | `goal` | Idempotent clear |

```json
{
  "command": "setSchedule",
  "placement": {
    "goal": "whorlytail://…/goal/…",
    "track": "whorlytail://…/track/…",
    "cycle": "whorlytail://…/track/…/cycle/…"
  }
}
```

### Bulk

**Proposal:** allow the new commands inside existing `bulk` once implemented, so Planning can
atomically place several goals. Nested `bulk` stays forbidden. Alpha may ship single commands
first and extend `bulk`'s allow-list in the same or a follow-up change (open sequencing).

### Interaction with backlog commands

`removeGoal` clears that goal's schedule (Lean `withBacklog`). Other backlog commands leave
schedules keyed by uid. No change to dependency / parent semantics.

## Refusals

Follow backlog style: HTTP 200 with `{"rejected": …, "version": <current>}` for domain refusals
that leave the log unmoved; malformed bodies stay 400.

| Tag | When |
| --- | --- |
| `goalNotFound` | Schedule references a missing goal (reuse existing shape) |
| `trackNotFound` | Track id unknown |
| `cycleNotFound` | Cycle unknown on that track |
| `cycleIntervalInvalid` | `startTime < endTime` fails |
| `cycleOverlap` | New/updated interval overlaps another cycle on the same track |

**Proposal for `cycleOverlap` witness:** nest the conflicting cycle the same way dependency
cycles nest edges:

```json
{
  "rejected": {
    "cycleOverlap": {
      "track": "whorlytail://…/track/…",
      "existing": {
        "cycle": "whorlytail://…/cycle/…",
        "interval": { "startTime": { "instant": "…" }, "endTime": { "instant": "…" } }
      },
      "attempted": {
        "cycle": "whorlytail://…/cycle/…",
        "interval": { "startTime": { "instant": "…" }, "endTime": { "instant": "…" } }
      }
    }
  },
  "version": 7
}
```

Exact witness nesting is open if a thinner form is preferred.

## Persistence sketch

Same plan SQLite DB and append-only `command_log`. Replay builds backlog **and** tracks/schedule.
Schema migration (`PRAGMA user_version`) adds whatever materialization tables (or pure log replay)
implementors choose; version semantics for clients stay the single log sequence.

Empty plan: zero tracks, empty schedule (open: auto-create a default track on `createPlan`).

## Client sync (follow-on)

Mirror goals/blocks/parents:

1. Conditional `tracks` and `schedule` queries.
2. IndexedDB (or incarnation-scoped cache) beside the backlog snapshot.
3. Pending overlay for track/cycle/schedule commands.
4. Stub protocol fixtures matching this sketch.
5. When a cycle or track disappears underfoot, drop local placements that pointed at it.

Doing eng consumes this sync; it is not this sketch.

## Out of scope for this sketch

- Goal due points / dates (Doing strain); still a separate product gap if needed for alpha UX.
- Track-level or calendar-level zone overrides ([time-zones.md](time-zones.md)).
- Server-side “current cycle” or band computation.
- Renaming the HTTP kind from `backlog` to `plan`.
- Full differential suite parity on day one (tracked as a child issue).

## Open decisions for Ariel

1. **Track identity:** stable UUID + ordered query array (proposed) vs Lean-faithful list indices
   on the wire?
2. **Track `title`:** required string (proposed) vs tracks with no payload beyond cycles?
3. **Default track:** create zero tracks until the player adds one (proposed) vs one default track
   at `createPlan`?
4. **Cycle bound encoding:** UTC `{ instant }` only for alpha (proposed) vs full `DateTime`
   (`Fixed` / `Wall`) from day one?
5. **Schedule query row:** include both `track` and `cycle` (proposed) or `cycle` alone?
6. **Track reorder / insert index:** append-only `addTrack` for alpha (proposed) vs
   `addTrack` with index / `moveTrack` now?
7. **`bulk`:** include track/cycle/schedule commands in the first server slice, or land single
   commands first?
8. **URI mismatch** (cycle URI's track ≠ `track` field): malformed request vs typed refusal?
9. **Punting:** purely client display displacement for alpha, or must it write `setSchedule` /
   `unsetSchedule`?
10. **Due points for Doing strain:** in or out of the alpha server gate beside tracks/cycles?

## Mapping to Lean

| Spec | Sketch |
| --- | --- |
| `Plan.tracks : List (Track D)` | Ordered `tracks` query; stable ids instead of `Fin` |
| `Track.cycles` + `no_overlaps` | Nested `cycles` + `cycleOverlap` refusal |
| `Cycle` bounds + membership | `interval` with UTC instants |
| `addTrack` / `removeTrack` / `updateTrack` | `addTrack`, `removeTrack`, `renameTrack` (+ interval updates on cycles) |
| `addCycle` / `removeCycle` / `updateCycle` | `addCycle`, `removeCycle`, `setCycleInterval` |
| `setSchedule` / `unsetSchedule` | same names; `placement` composite |
| `cycleOf?` / `trackOf?` / `goalsInCycle` | Derived client-side from `schedule` + `tracks` |
| `cycleAt?` | Derived client-side |
