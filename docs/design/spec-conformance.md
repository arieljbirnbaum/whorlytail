# Spec conformance: the Haskell core against the Lean spec

The Lean spec in `spec/WhorlytailSpec/` is the reference for the Haskell core in
`core/src/Whorlytail/`. This document lists every assumption the spec makes about its carrier
types and every operation it defines, what the Haskell core has for each, how that is tested, and
where the two disagree.

The spec requires structure: goals in a backlog, an acyclic dependency relation, parent links that
carry a dependency edge, placement of goals into cycles that exist, and cycles with `startTime <
endTime` that do not overlap on one track. `Instant` is the linear order on those cycle boundaries.
Status is stored on a goal and changed by `setStatus`.
The core stores a goal's title and description beside its status. The spec goal is the status.

## How the comparison works

**Reference domain.** The spec is generic over a `Domain`. `spec/WhorlytailReference/Domain.lean`
instantiates it concretely:

| Carrier | Choice | Why |
| --- | --- | --- |
| `ι` (uids) | `ℕ` | Decidable equality and a total order, so states print canonically. |
| `τ` (instants) | `ℤ` | A linear order, unbounded both ways. |

**Reference interpreter.** `WhorlytailReference` is a thin instantiation of `WhorlytailSpec` on
concrete carriers: it decides each mutation precondition and applies the matching spec
operation, or reports which check failed. It does not re-implement backlog or plan logic.

`spec/WhorlytailReference/Backlog.lean` runs the Haskell backlog API through the spec's own
mutations (`goalNotFound` or `dependencyCycle` on failure). Theorems in the same file pin each
command and the state lists to the spec definition they stand for (see
[Equivalences](#equivalences)).

`spec/WhorlytailReference/Plan.lean` does the same for the plan API in
[tracks-cycles-api.md](tracks-cycles-api.md): it calls `WhorlytailSpec.Plan` mutations (flat
track ids, plan-scoped cycle ids, goal→cycle schedule, dues, `moveCycle`) after deciding
membership, index bounds, interval well-formedness, and overlap.

`setGoal` takes `title` and `description`. The interpreter checks the strings and does not store
them. A new uid is `addGoal` with status `needsAction`. An existing uid leaves the spec backlog
unchanged. The core replaces the stored text and keeps the status.

The differential suite compares goals, blocks, parents, tracks, cycles, schedule and dues with the
reference. It checks the core's stored title and description against the `setGoal` command that
wrote them, including the non-ASCII, quote and newline strings the generator draws. Instant `ℤ`
bounds map to core `Fixed` `DateTime` values in UTC for the comparison.

**Executable.** `lake build whorlytail-ref` (in `spec/`) builds a process that reads one JSON request
per line on stdin and answers one JSON line on stdout. Requests are `reset`, backlog and plan
commands, and `state` (goals, blocks, parents, tracks, cycles, schedule, dues). The header of
`spec/RefMain.lean` documents the protocol.

**Differential suite.** `core/test-differential/` (`cabal test whorlytail-core-differential`)
generates random command sequences with Hedgehog and runs each through both the core and the
reference. After every step it compares the outcome and the canonical plan state, and, for an
accepted `setGoal`, the title and description the core stored. The property `agrees with the spec
on every step` runs 1000 sequences. Haskell entity ids are UUIDs and reference ids are naturals,
so each test draws a pool of distinct UUIDs and maps pool index `i` to reference uid `i`. When the
core reports a dependency cycle, the suite also checks that the reported witness is a closed cycle
of existing edges plus the attempted one; the spec does not specify witnesses, so that check is
core-only.

The suite looks for the executable at `$WHORLYTAIL_REF`, then at
`spec/.lake/build/bin/whorlytail-ref`. Without it, the suite prints that it skipped and passes,
unless `WHORLYTAIL_REF_REQUIRED` is set. The CI `differential` job sets it.

**Conventions where the spec is silent.** The spec has no initial state, no upsert and no error
values, so the interpreter fixes these:

- The initial state is the backlog with no goals (`Reference.emptyBacklog`).
- `setGoal` on a new uid is `addGoal` with status `needsAction`. On an existing uid the spec
  backlog is unchanged. In both cases the command's title and description are not stored.
- `setStatus` is `updateGoal` replacing the status.
- Commands the core treats as idempotent (`removeGoal`, `removeDependencyEdge`, `unsetParent`) are
  no-ops when an endpoint is missing, where the spec would have no mutation to apply.
- A command with two endpoints reports the first missing one, blocker (or child) first.

## Equivalences

Every spec definition the interpreter uses runs as written; none needed a computable
replacement. The bridging lemmas, all proved (no `sorry`, no axioms beyond Lean's standard ones):

| Lemma (`Reference.`) | Statement |
| --- | --- |
| `key?_eq_some_iff`, `key?_eq_none_iff`, `key?_val` | Membership lookup agrees with `Finset` membership. |
| `run_setGoal_existing` | On an existing goal, `setGoal` leaves the spec backlog unchanged. |
| `run_setGoal_missing` | On a missing uid, `setGoal` is `addGoal` of a `needsAction` goal. |
| `run_addDependencyEdge` | Between existing goals, the command is `Backlog.addDependency` or a cycle refusal, decided by `Relation.ReflTransGen` on the spec's dependency relation. |
| `run_setParent` | Between existing goals, the command is `Backlog.setParent` or a cycle refusal. |
| `run_setStatus`, `run_setStatus_missing` | The command is `updateGoal` on an existing goal and a `goalNotFound` refusal otherwise. |
| `mem_blocks_iff`, `mem_parents_iff` | The `state` lists contain exactly the dependency edges and the `IsChildOf` links. |

`spec/WhorlytailReference/Examples.lean` evaluates `Plan.cycleAt?` at build time, through
`Fintype.choose`. Non-overlap on a track makes the cycle containing an instant unique, and
`cycleAt?` is that cycle.

## Inventory

Status key: **tested** means the differential suite compares it; **gap** means the core has no
counterpart yet; **n/a** means proof infrastructure or a core-only check with nothing for the
reference to compare.

### Carrier assumptions

| Spec item | Assumption | Computable | Haskell counterpart | Test strategy | Status |
| --- | --- | --- | --- | --- | --- |
| `Domain` (`Domain.lean`) | Bundles `ι τ` with `DecidableEq ι` and `Instant τ`. | yes | none; the core fixes its carriers | Reference domain instantiates it | gap |
| `Uid ι` (`Id.lean`) | `DecidableEq ι` | yes | `Uid a = Uid UUID` with `Eq`, `Ord` | Pool bijection UUID ↔ ℕ | tested |
| `Instant τ` (`Instant.lean`) | Linear order (`PartialOrder` and totality) with decidable `≤` | yes | cycle/due bounds via `DateTime` + `resolve` | Reference `ℤ` ↔ core `Fixed` UTC | tested |

Zones are not an `Instant` concern. How the core stores a zone beside an instant is in
`time-zones.md`.

### Goals and statuses

| Spec item | Assumption or meaning | Computable | Haskell counterpart | Test strategy | Status |
| --- | --- | --- | --- | --- | --- |
| `Goal.Status` | `needsAction`, `inProgress`, `completed`, `cancelled` | yes | `GoalStatus` | Differential | tested |
| `Goal` | The status field | yes | the status half of `goals` | Differential | tested |

Title and description are `GoalPayload` in the core and are accepted by `setGoal`. The differential
suite checks them against the command that wrote them. Core tests also round-trip a backlog that
contains them.

### Backlog structure (`Backlog/Basic.lean`)

| Spec item | Assumption or meaning | Computable | Haskell counterpart | Test strategy | Status |
| --- | --- | --- | --- | --- | --- |
| `Backlog.goals` | `Finmap` from uid to goal | yes | `goals :: Map GoalId (GoalPayload, GoalStatus)` | Differential state (uid and status) | tested |
| `Backlog.dependency` | `Digraph` on keys; `Adj a b` is "a requires b" | yes | `blocks :: Map GoalId (Set GoalId)`, blocker to blocked | Differential state (edges flipped) | tested |
| `decidableDependency` | Edges decidable | yes | implicit | — | n/a |
| `deps_well_founded` | Dependencies acyclic | yes (Prop) | acyclicity check in `addDependencyEdge`, `fromParts` | Differential outcomes; core-only witness check | tested |
| `Backlog.parent?` | At most one parent per goal, carrying a dependency edge (parent requires child) | yes | `parents :: Map GoalId GoalId`; `fromParts` checks the edge | Differential state | tested |
| empty blocker sets | not representable | — | `fromParts` rejects `EmptyBlockSet` | Core tests only | n/a |
| `Requires` | The dependency edge, `dependency.Adj` | yes | the `blocks` map | Differential state | tested |
| `IsChildOf`, `Comprises` | The parent link, and the same link with the arguments flipped | yes | `parents` | Differential state (`mem_parents_iff`) | tested |
| `IsDescendantOf` | Transitive closure of `IsChildOf` | yes | none exported | — | gap |

### Backlog mutations (`Backlog/Mutations.lean`)

| Spec item | Precondition | Haskell counterpart | Test strategy | Status |
| --- | --- | --- | --- | --- |
| `addGoal` | uid fresh | `setGoal` on a new id | Differential | tested |
| `updateGoal` | target exists | `setStatus` (`setState` in the core) | Differential | tested |
| `removeGoal` | target exists; drops incident edges and parent links into it | `removeGoal`, idempotent | Differential | tested |
| `addDependency` | no path from requisite to dependent, the empty path included | `addDependencyEdge`, refuses with a cycle witness | Differential, plus witness check | tested |
| `removeDependency` | none; clears the parent link the edge carried | `removeDependencyEdge`, idempotent | Differential | tested |
| `setParent` | no path from child to parent; overwrites the old parent and keeps the old edge | `setParent` | Differential | tested |
| `unsetParent` | none; keeps the dependency edge | `unsetParent`, idempotent | Differential | tested |
| `MutationLemmas.lean` | keys and adjacency after each mutation | — | Covered by the state comparison | n/a |
| none | — | `fromParts` validates stored parts | Core round-trip property; the spec has no counterpart, since its states are well-formed by construction | n/a |
| none | — | `applyEdits` applies a list, then checks `fromParts` once | Core tests. A sequence of individually accepted steps matches. A middle state `addDependencyEdge` would refuse can still be accepted. `setState` of an absent goal names its index. The spec has no batch | n/a |

`setGoal` on an existing id replaces the payload in the core and leaves the spec backlog unchanged
(`run_setGoal_existing`).

### Cycles and tracks (`Cycle.lean`, `Plan.lean`)

| Spec item | Meaning | Computable | Haskell counterpart | Test strategy | Status |
| --- | --- | --- | --- | --- | --- |
| `Cycle` | `startTime < endTime` | yes | `CycleInterval` with `DateTime` bounds | Differential + core units | tested |
| membership | half-open `[startTime, endTime)` | yes | resolved-instant membership in `Plan` | Differential overlap cases | tested |
| `Cycle.Overlaps`, `overlaps_comm`, `overlaps_of_common_point` | Overlap of half-open intervals | yes | `intervalsOverlap` | Differential | tested |
| `Plan` cycle ops | Freshness, track membership, and disjointness on a track; `cycleOverlap` names the earliest-inserted overlapping cycle (spec/reference `cycleOrder` / core `cycleOrder`; snapshots store that order under each track; `moveCycle` appends so plan-wide order stays recoverable) | yes | `addCycle`, `removeCycle`, `setCycleInterval`, `moveCycle` | Differential + core units | tested |
| `Plan.cycleAt?` | The unique cycle on a track containing an instant, through `Fintype.choose` | yes, checked in `Examples.lean` | none exported (client-side in alpha) | — | gap |

### Plans (`Plan.lean`)

The formal `Plan` matches the product shape in [tracks-cycles-api.md](tracks-cycles-api.md):
ordered track ids, plan-scoped cycles (track membership plus interval), schedule as goal→cycle,
and dues as goal→Instant. `removeTrack` requires the track to hold no cycles. The reference
interpreter applies these mutations; the Haskell core uses the same surface.

| Spec item | Meaning | Status |
| --- | --- | --- |
| `Plan.tracks` | Ordered track ids | tested (`addTrack` / `moveTrack` / `removeTrack`) |
| `Plan.cycles` / `Plan.cycleOrder` | Plan-scoped cycle id → track + interval; non-overlap on a track; insertion order for `cycleOverlap` witnesses (`moveCycle` appends) | tested (`addCycle` / `removeCycle` / `setCycleInterval` / `moveCycle`) |
| `Plan.scheduled?` | Each goal in at most one cycle that exists | tested (`setSchedule` / `unsetSchedule`) |
| `Plan.due?` | Each goal at most one due Instant | tested (`setDue` / `unsetDue`) |
| `addTrack`, `removeTrack`, `moveTrack` | Track order and membership | tested |
| `setSchedule`, `unsetSchedule` | Place a goal into a cycle, or clear that placement | tested |
| `withBacklog` and the lifted backlog mutations | Keep each goal's schedule and due by uid | tested |
| `cycleOf?`, `trackOf?`, `goalsInCycle` | Where a goal is placed, and which goals share a cycle | gap (derived client-side) |

### Proof infrastructure

`DecidableTransGen.lean`, `WellFounded.lean` and `Finmap.lean` provide decidability of
`TransGen` and `ReflTransGen` on finite carriers, well-foundedness on finite carriers, and `Finmap`
lemmas. The reference relies on them for every dependency-cycle check. Nothing here needs a
Haskell counterpart.

### Counts

- Carrier assumptions: 3 rows. 2 are tested (`Uid`, `Instant` via cycle/due bounds) and 1 is a gap (`Domain` bundle).
- Goals and statuses: 2 rows, both tested. Payload text is core state, checked against the command.
- Backlog structure: 9 rows. 6 are tested, 1 is a gap (`IsDescendantOf`) and 2 are n/a.
- Backlog mutations: 10 rows. 7 are tested and 3 are n/a. Every mutation the spec defines runs as written in Lean.
- Cycles and tracks: 5 rows. 4 are tested and `Plan.cycleAt?` remains a gap (evaluated in `Examples.lean`).
- Plans: 8 rows. 7 are tested (including dues and plan-scoped cycle ops); derived lookups stay a gap.
