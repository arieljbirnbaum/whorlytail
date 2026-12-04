# Spec conformance: the Haskell core against the Lean spec

The Lean spec in `spec/WhorlytailSpec/` is the reference for the Haskell core in
`core/src/Whorlytail/Backlog.hs`. This document lists every assumption the spec makes about its
carrier types and every operation it defines, what the Haskell core has for each, how that is
tested, and where the two disagree.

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

**Reference interpreter.** `spec/WhorlytailReference/Backlog.lean` runs the Haskell API's commands
through the spec's own mutations. Spec mutations take their preconditions as proofs; the
interpreter decides each one with the spec's decidability instances and reports the failed
precondition (`goalNotFound` or `dependencyCycle`). Theorems in the same file pin each command
and the state lists to the spec definition they stand for (see [Equivalences](#equivalences)).

`setGoal` takes `title` and `description`. The interpreter checks the strings and does not store
them. A new uid is `addGoal` with status `needsAction`. An existing uid leaves the spec backlog
unchanged. The core replaces the stored text and keeps the status.

The differential suite compares uid, status, dependency edges and parent links with the reference.
It checks the core's stored title and description against the `setGoal` command that wrote them,
including the non-ASCII, quote and newline strings the generator draws.

**Executable.** `lake build whorlytail-ref` (in `spec/`) builds a process that reads one JSON request
per line on stdin and answers one JSON line on stdout. Requests are `reset`, the seven commands,
and `state` (goals as uid and status, dependency edges, and parent links). The header of
`spec/RefMain.lean` documents the protocol.

**Differential suite.** `core/test-differential/` (`cabal test whorlytail-core-differential`)
generates random command sequences with Hedgehog and runs each through both the core and the
reference. After every step it compares the outcome and the canonical state, and, for an accepted
`setGoal`, the title and description the core stored. The property `agrees with the spec on every
step` runs 1000 sequences over all four statuses. Haskell goal ids are UUIDs and reference ids
are naturals, so each test draws a pool of distinct UUIDs and maps pool index `i` to reference uid
`i`. When the core reports a cycle, the suite also checks that the reported witness is a closed
cycle of existing edges plus the attempted one; the spec does not specify witnesses, so that check
is core-only.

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

`spec/WhorlytailReference/Examples.lean` evaluates `Track.cycleAt?` at build time, through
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
| `Instant τ` (`Instant.lean`) | Linear order (`PartialOrder` and totality) with decidable `≤` | yes | none; cycle boundaries are not in the core yet | Reference domain uses `ℤ` | gap |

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

### Cycles and tracks (`Cycle.lean`, `Track.lean`)

| Spec item | Meaning | Computable | Haskell counterpart | Test strategy | Status |
| --- | --- | --- | --- | --- | --- |
| `Cycle` | `startTime < endTime` | yes | none | — | gap |
| membership | half-open `[startTime, endTime)` | yes | none | — | gap |
| `Cycle.Overlaps`, `overlaps_of_common_point` | Overlap of half-open intervals | yes | none | — | gap |
| `Track` | cycles, pairwise non-overlapping | yes | none | — | gap |
| `addCycle`, `removeCycle`, `updateCycle` | Freshness and disjointness preconditions | yes | none | — | gap |
| `cycleAt?` | The unique cycle containing an instant, through `Fintype.choose` | yes, checked in `Examples.lean` | none | — | gap |

### Plans (`Plan.lean`)

The spec's `Plan` is tracks, a backlog, and a partial schedule of goals into cycles that exist on
those tracks. The server's per-plan database holds only the backlog, so everything here is a gap.

| Spec item | Meaning | Status |
| --- | --- | --- |
| `Plan.tracks` | The tracks of the plan | gap |
| `Plan.scheduled?` | Each goal in at most one cycle, and only a cycle that exists | gap |
| `addTrack`, `removeTrack`, `updateTrack` | Reindex schedules; clear those into removed cycles | gap |
| `setSchedule`, `unsetSchedule` | Place a goal into a cycle, or clear that placement | gap |
| `withBacklog` and the lifted backlog mutations | Keep each goal's schedule by uid | gap |
| `cycleOf?`, `trackOf?`, `goalsInCycle` | Where a goal is placed, and which goals share a cycle | gap |

### Proof infrastructure

`DecidableTransGen.lean`, `WellFounded.lean` and `Finmap.lean` provide decidability of
`TransGen` and `ReflTransGen` on finite carriers, well-foundedness on finite carriers, and `Finmap`
lemmas. The reference relies on them for every dependency-cycle check. Nothing here needs a
Haskell counterpart.

### Counts

- Carrier assumptions: 3 rows. 1 is tested (`Uid`) and 2 are gaps.
- Goals and statuses: 2 rows, both tested. Payload text is core state, checked against the command.
- Backlog structure: 9 rows. 6 are tested, 1 is a gap (`IsDescendantOf`) and 2 are n/a.
- Backlog mutations: 10 rows. 7 are tested and 3 are n/a. Every mutation the spec defines runs as written in Lean.
- Cycles and tracks: 6 rows, all gaps. `cycleAt?` is evaluated in `Examples.lean`.
- Plans: 6 rows, all gaps.
