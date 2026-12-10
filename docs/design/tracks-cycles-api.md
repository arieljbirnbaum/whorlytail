# Tracks, cycles, and schedule (API sketch)

Sketch for First Alpha. Decisions of 2026-12-10 (Ariel). Decision-complete.
Structural source of truth: Lean `Plan` / `Track` / `Cycle` in `spec/WhorlytailSpec/`.
Wire ownership and nesting rules: [interface-shape.md](interface-shape.md).
UX that needs this surface: [doing-screen.md](doing-screen.md).
Dates and zones: [time-zones.md](time-zones.md).
Gap inventory today: [spec-conformance.md](spec-conformance.md).

This document proposes the HTTP shape. It is not yet implemented.

## Locked decisions (Ariel, 2026-12-10)

1. **Ids:** Abstract id type in server logic. Production path uses stable UUIDs for every
   entity, including tracks and cycles. The differential path uses indices for Lean-derived
   test vectors. Tracks still carry **positional order** in the product (scale hierarchy).
2. **Track title:** none. A track is its id, its order, and its cycles.
3. **Default track:** `createPlan` creates **zero** tracks. The player adds tracks explicitly.
4. **Cycle / due bounds:** full core `DateTime` (`Fixed` / `Wall` with zone), not UTC-only.
   Alpha testers are not on UTC.
5. **Schedule:** goal → cycle only. Which track a cycle sits on is membership of that cycle,
   not part of the schedule row.
6. **Track order:** not append-only. Support insert position and reorder as needed for scale
   hierarchy.
7. **`bulk`:** include the new commands in the first server slice.
8. **Cycle identity:** flat and stable. Cycle URIs are **not** nested under a track. Moving a
   cycle to another track does **not** change its id or URI.
9. **Punting:** a client UX action that expands to a **sequence of backend calls** (create goal,
   link + schedule, cancel current). Not a display-only displacement.
10. **Due points:** in this alpha server gate (with tracks/cycles/schedule).

## Domain (alpha)

A plan holds:

| Part | Meaning |
| --- | --- |
| Backlog | Goals, acyclic `blocks`, parent links (already shipped) |
| Tracks | Ordered list of tracks; each track holds a set of cycles |
| Schedule | Partial map from goal → one cycle that exists |
| Dues | Partial map from goal → a due `DateTime` |

A **cycle** is a half-open interval `[startTime, endTime)` whose bounds are `DateTime` values,
plus membership in exactly one track at a time. Comparison for overlap and membership uses the
resolved instant order (`resolve` in [time-zones.md](time-zones.md)). Cycles on one track do
not overlap. At most one cycle on a track contains a given instant (`cycleAt?` in the spec).

A goal is scheduled into **at most one** cycle, and only into a cycle that exists. Removing a
cycle clears schedules that pointed at it. Removing a track refuses while it still has cycles,
or clears those cycles first — **proposal:** `removeTrack` refuses with `trackNotEmpty` if the
track still has cycles; the client moves or removes cycles first (keeps cycle ids stable and
avoids surprising mass clears). Removing a goal clears its schedule and its due.

Display readings (current cycle, bands, strain) stay client-side. The server keeps structure
well-formed; it does not invent “current cycle” as stored state. Punting is a client composition
of real commands (see [Punting](#punting)).

## Identifiers and URIs

Goals already use plan-scoped UUIDs on the production wire:

```text
whorlytail://{user}@{server}/plan/{planId}/goal/{goalId}
```

Tracks and cycles are siblings under the plan (client-supplied UUIDs on create):

```text
whorlytail://{user}@{server}/plan/{planId}/track/{trackId}
whorlytail://{user}@{server}/plan/{planId}/cycle/{cycleId}
```

A cycle’s URI does **not** embed its track. Track membership is state: which track currently
holds the cycle. `moveCycle` changes that membership and leaves the cycle id/URI unchanged, so
schedule rows that point at the cycle stay valid.

Core and wire logic stay generic over an abstract id type. The differential / Lean reference
path may instantiate ids as indices; production HTTP always uses UUID URIs above. Track
**order** is independent of id: the `tracks` query array is ordered, and commands can insert or
move tracks in that order. Cycle ids are unique per plan (not only per track).

## DateTime on the wire

Cycle bounds and due points use the core `DateTime` from [time-zones.md](time-zones.md):

- `Fixed`: an instant plus the zone it is shown in.
- `Wall`: a local date-time plus a zone name; the instant is `resolve`d with the pinned tz
  rules (gap / ambiguity as documented there).

**Proposed closed encoding** (discriminated object; exact field names to seal in Haskell
autodocodec):

```json
{ "fixed": { "instant": "2026-12-15T09:00:00Z", "timeZone": "Europe/Berlin" } }
```

```json
{ "wall": { "local": "2026-12-15T10:00:00", "timeZone": "Europe/Berlin" } }
```

Unknown zone names refuse as `timeZoneInvalid` (same tag as profile / plan zone commands).
Overlap and `startTime < endTime` are decided on resolved instants.

## Request envelope

Keep the existing plan-addressed kind `"backlog"` for alpha. Renaming the kind to `"plan"` would
match Lean naming but break every client; treat rename as post-alpha.

Reads (`POST /query`) and writes (`POST /rpc`) keep `plan`, `version`, and for writes
`idempotencyKey`, exactly as in [conditional-requests.md](conditional-requests.md). Track,
schedule, and due mutations append to the **same** plan `command_log` and advance the same
sequence that `goals` / `blocks` / `parents` already share.

```json
{"backlog": {"plan": "whorlytail://ada@whorlytail.test/plan/…", "query": "tracks", "version": 7}}
```

```json
{
  "backlog": {
    "plan": "whorlytail://ada@whorlytail.test/plan/…",
    "command": "addTrack",
    "track": "whorlytail://ada@whorlytail.test/plan/…/track/…",
    "index": 0,
    "idempotencyKey": "…",
    "version": 7
  }
}
```

## Nested composites

| Concept | Wire record | Used by |
| --- | --- | --- |
| Cycle interval | `interval: { startTime, endTime }` | cycle commands, `tracks` query entries |
| Bound | `startTime` / `endTime`: a `DateTime` object | inside `interval`; due values |
| Schedule placement | `placement: { goal, cycle }` | `setSchedule`; mirrors schedule query rows |
| Due assignment | `due` on `{ goal, due }` | `setDue`; mirrors `dues` query rows |

Do not flatten interval endpoints onto the command beside `command`. Do not put `track` on
schedule placements. Same nesting rule as `edge` on dependency commands.

## Queries

Extend `parseBacklogQuery` with tags beside `goals` / `blocks` / `parents`:

### `tracks`

Result: array of tracks in **display order**. Each track nests its current cycles ordered by
resolved `startTime` ascending. Cycle URIs are flat plan-scoped ids.

```json
{
  "version": 8,
  "result": [
    {
      "track": "whorlytail://…/track/…",
      "cycles": [
        {
          "cycle": "whorlytail://…/cycle/…",
          "interval": {
            "startTime": {
              "wall": { "local": "2026-12-08T00:00:00", "timeZone": "Europe/Berlin" }
            },
            "endTime": {
              "wall": { "local": "2026-12-15T00:00:00", "timeZone": "Europe/Berlin" }
            }
          }
        }
      ]
    }
  ]
}
```

Closed keys: track object `{ track, cycles }`; cycle object `{ cycle, interval }`; interval
`{ startTime, endTime }`; each bound a closed `DateTime`.

### `schedule`

Result: array of placements (goals with no schedule omitted). Goal → cycle only.

```json
{
  "version": 8,
  "result": [
    {
      "goal": "whorlytail://…/goal/…",
      "cycle": "whorlytail://…/cycle/…"
    }
  ]
}
```

Closed keys per row: `{ goal, cycle }`. The track is recovered from the `tracks` query
(which track currently lists that cycle).

### `dues`

Result: array of goals that have a due point.

```json
{
  "version": 8,
  "result": [
    {
      "goal": "whorlytail://…/goal/…",
      "due": {
        "wall": { "local": "2026-12-12T17:00:00", "timeZone": "Europe/Berlin" }
      }
    }
  ]
}
```

Closed keys per row: `{ goal, due }`.

No `cycleAt` query in alpha: the client has resolved instants and the track list.

## Commands

All live under `"backlog"` with closed key allow-lists. Haskell owns codecs via autodocodec;
decode with closed parsers; publish sealed schema.

### Tracks

| Command | Fields | Behaviour |
| --- | --- | --- |
| `addTrack` | `track`, `index` | Fresh track id; empty cycles; insert at `index` in `[0, length]` |
| `removeTrack` | `track` | Idempotent if missing; refuses `trackNotEmpty` if it still has cycles |
| `moveTrack` | `track`, `index` | Reorder; refuse if track missing; `index` in `[0, length-1]` after removal from old slot |

There is no track title and no `renameTrack`.

### Cycles

| Command | Fields | Behaviour |
| --- | --- | --- |
| `addCycle` | `track`, `cycle`, `interval` | Fresh plan-scoped cycle id; place on that track; refuse overlap or bad interval |
| `removeCycle` | `cycle` | Idempotent if missing; clears schedules into it |
| `setCycleInterval` | `cycle`, `interval` | Replace bounds on the cycle’s current track; refuse overlap / bad interval / missing |
| `moveCycle` | `cycle`, `track` | Move to another track **without** changing cycle id; refuse overlap on the destination / missing |

`track` appears only when membership is being set (`addCycle`, `moveCycle`). It is never
encoded into the cycle URI, so there is no URI-vs-field contradiction.

```json
{
  "command": "addCycle",
  "track": "whorlytail://…/track/…",
  "cycle": "whorlytail://…/cycle/…",
  "interval": {
    "startTime": {
      "wall": { "local": "2026-12-15T00:00:00", "timeZone": "Europe/Berlin" }
    },
    "endTime": {
      "wall": { "local": "2026-12-22T00:00:00", "timeZone": "Europe/Berlin" }
    }
  }
}
```

```json
{
  "command": "moveCycle",
  "cycle": "whorlytail://…/cycle/…",
  "track": "whorlytail://…/track/…"
}
```

```json
{
  "command": "setCycleInterval",
  "cycle": "whorlytail://…/cycle/…",
  "interval": {
    "startTime": {
      "wall": { "local": "2026-12-15T00:00:00", "timeZone": "Europe/Berlin" }
    },
    "endTime": {
      "wall": { "local": "2026-12-29T00:00:00", "timeZone": "Europe/Berlin" }
    }
  }
}
```

### Schedule

| Command | Fields | Behaviour |
| --- | --- | --- |
| `setSchedule` | `placement` | Goal and cycle must exist; overwrites prior placement |
| `unsetSchedule` | `goal` | Idempotent clear |

```json
{
  "command": "setSchedule",
  "placement": {
    "goal": "whorlytail://…/goal/…",
    "cycle": "whorlytail://…/cycle/…"
  }
}
```

### Dues

| Command | Fields | Behaviour |
| --- | --- | --- |
| `setDue` | `goal`, `due` | Goal must exist; replaces any previous due |
| `unsetDue` | `goal` | Idempotent clear |

```json
{
  "command": "setDue",
  "goal": "whorlytail://…/goal/…",
  "due": {
    "wall": { "local": "2026-12-12T17:00:00", "timeZone": "Europe/Berlin" }
  }
}
```

### Bulk

The first server slice allows the new commands inside existing `bulk` (track, cycle, schedule,
due), including `moveCycle`. Nested `bulk` stays forbidden. Clients that punt or restructure
several goals can send one atomic batch.

### Interaction with backlog commands

`removeGoal` clears that goal's schedule and due (Lean `withBacklog` plus the due map). Other
backlog commands leave schedules and dues keyed by uid. No change to dependency / parent
semantics. `moveCycle` does not touch schedule rows: they still name the same cycle id.

## Punting

Punting is a **Doing-screen gesture**, not a single server command. The client expands it into a
sequence of backend calls, for example:

1. `setGoal` — create the deferred stand-in (or reuse an existing goal, depending on UX),
2. dependency / parent link as the design requires,
3. `setSchedule` (and possibly `setDue`) for the deferred work,
4. `setState` → `cancelled` (or another agreed disposition) on the goal being punted away from
   “now.”

Prefer wrapping that sequence in `bulk` when the steps must land atomically. Exact step list is
owned by Doing / Planning UX; the server only provides the primitives.

## Refusals

Follow backlog style: HTTP 200 with `{"rejected": …, "version": <current>}` for domain refusals
that leave the log unmoved; malformed bodies stay 400.

| Tag | When |
| --- | --- |
| `goalNotFound` | Schedule or due references a missing goal (reuse existing shape) |
| `trackNotFound` | Track id unknown |
| `cycleNotFound` | Cycle id unknown on the plan |
| `cycleIntervalInvalid` | Resolved `startTime < endTime` fails |
| `cycleOverlap` | New/updated interval (or moved cycle) overlaps another cycle on the target track |
| `timeZoneInvalid` | `DateTime` carries an unknown zone name |
| `trackIndexInvalid` | `index` out of range for `addTrack` / `moveTrack` |
| `trackNotEmpty` | `removeTrack` while the track still has cycles |

**Proposal for `cycleOverlap` witness:**

```json
{
  "rejected": {
    "cycleOverlap": {
      "track": "whorlytail://…/track/…",
      "existing": {
        "cycle": "whorlytail://…/cycle/…",
        "interval": { "startTime": { "…": "…" }, "endTime": { "…": "…" } }
      },
      "attempted": {
        "cycle": "whorlytail://…/cycle/…",
        "interval": { "startTime": { "…": "…" }, "endTime": { "…": "…" } }
      }
    }
  },
  "version": 7
}
```

## Persistence sketch

Same plan SQLite DB and append-only `command_log`. Replay builds backlog, tracks/schedule, and
dues. Schema migration (`PRAGMA user_version`) adds whatever materialization tables (or pure log
replay) implementors choose; version semantics for clients stay the single log sequence.

Cycle rows store a stable cycle id and a foreign track id (membership). Moving a cycle updates
membership only.

Empty plan: zero tracks, empty schedule, empty dues.

## Client sync (follow-on)

Mirror goals/blocks/parents:

1. Conditional `tracks`, `schedule`, and `dues` queries.
2. IndexedDB (or incarnation-scoped cache) beside the backlog snapshot.
3. Pending overlay for track/cycle/schedule/due commands (including `moveCycle`).
4. Stub protocol fixtures matching this sketch.
5. When a cycle disappears, drop local placements that pointed at it. Track membership changes
   do not invalidate schedule rows keyed by cycle id.
6. Punting UI composes the command sequence (ideally via `bulk`).

Doing eng consumes this sync; it is not this sketch.

## Out of scope for this sketch

- Track-level or calendar-level zone overrides ([time-zones.md](time-zones.md) still says not
  modelled).
- Server-side “current cycle” or band computation.
- Renaming the HTTP kind from `backlog` to `plan`.
- Full differential suite parity on day one (tracked as a child issue) — but the core must keep
  an abstract id so that path can use indices.

## Mapping to Lean

| Spec | Sketch |
| --- | --- |
| `Plan.tracks : List (Track D)` | Ordered `tracks` query; production UUIDs; abstract ids in core |
| `Track.cycles` + `no_overlaps` | Nested `cycles` under each track + `cycleOverlap` refusal; cycle ids plan-scoped |
| `Cycle` bounds + membership | `interval` with full `DateTime` bounds; membership via track / `moveCycle` |
| `addTrack` / `removeTrack` / `updateTrack` | `addTrack` (with index), `removeTrack`, `moveTrack` |
| `addCycle` / `removeCycle` / `updateCycle` | `addCycle`, `removeCycle`, `setCycleInterval`, `moveCycle` |
| `setSchedule` / `unsetSchedule` | same names; `placement: { goal, cycle }` |
| Goal due (Doing UX) | `dues` query; `setDue` / `unsetDue` |
| `cycleOf?` / `trackOf?` / `goalsInCycle` | Derived client-side from `schedule` + `tracks` |
| `cycleAt?` | Derived client-side |
