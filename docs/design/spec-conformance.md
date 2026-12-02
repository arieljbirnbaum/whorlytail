# Spec conformance: the Haskell core against the Lean spec

The Lean spec in `spec/WhorlytailSpec/` is the reference for the Haskell core in
`core/src/Whorlytail/Backlog.hs`. This document lists every assumption the spec makes about its
carrier types and every operation it defines, what the Haskell core has for each, how that is
tested, and where the two disagree.

## How the comparison works

**Reference domain.** The spec is generic over a `Domain`. `spec/WhorlytailReference/Domain.lean`
instantiates it concretely:

| Carrier | Choice | Why |
| --- | --- | --- |
| `ι` (uids) | `ℕ` | Decidable equality and a total order, so states print canonically. |
| `δ` (durations) | `ℕ` | Preorder with `⊥ = 0`, decidable `=` and `≤`. |
| `τ` (instants) | `ℤ` | Linear order, unbounded both ways, so `residual` never clamps. |
| `κ`, `σ` (calendar) | `Unit`, `Fin 3` | One calendar kind, three scales (week < month < year). |

`Time ℤ ℕ` is `after (d, t) = t + d` and `residual (d, t) = t - d`. Building the instance proves
every `Time` law for these carriers, so the spec's time assumptions are satisfiable.

**Reference interpreter.** `spec/WhorlytailReference/Backlog.lean` runs the Haskell API's commands
through the spec's own mutations. Spec mutations take their preconditions as proofs; the
interpreter decides each one with the spec's decidability instances and reports the failed
precondition (`goalNotFound` or `dependencyCycle`). Theorems in the same file pin each command
and query to the spec definition it stands for (see [Equivalences](#equivalences)).

**Executable.** `lake build whorlytail-ref` (in `spec/`) builds a process that reads one JSON request
per line on stdin and answers one JSON line on stdout. Requests are `reset`, the seven commands,
and `state` (goals, dependency edges, parent links, next goals, and the finished goals with an
unfinished child). The header of
`spec/RefMain.lean` documents the protocol.

**Differential suite.** `core/test-differential/` (`cabal test whorlytail-core-differential`)
generates random command sequences with Hedgehog and runs each through both the core and the
reference. After every step it compares the outcome and the whole canonical state. Haskell goal
ids are UUIDs and reference ids are naturals, so each test draws a pool of distinct UUIDs and maps
pool index `i` to reference uid `i`. When the core reports a cycle, the suite also checks that the
reported witness is a closed cycle of existing edges plus the attempted one; the spec does not
specify witnesses, so that check is core-only.

The suite looks for the executable at `$WHORLYTAIL_REF`, then at
`spec/.lake/build/bin/whorlytail-ref`. Without it, the suite prints that it skipped and passes,
unless `WHORLYTAIL_REF_REQUIRED` is set. The CI `differential` job sets it.

**Conventions where the spec is silent.** The spec has no initial state, no upsert, no status
mutation and no error values, so the interpreter fixes these:

- The initial state is the backlog with no goals (`Reference.emptyBacklog`).
- `setGoal` on a new uid is `addGoal` with status `needsAction` and no due date or estimate.
  On an existing uid it is `updateGoal` replacing only the payload.
- `setStatus` is `updateGoal` replacing only the status.
- Commands the core treats as idempotent (`removeGoal`, `removeDependencyEdge`, `unsetParent`) are
  no-ops when an endpoint is missing, where the spec would have no mutation to apply.
- A command with two endpoints reports the first missing one, blocker (or child) first.

## Equivalences

Every spec definition the interpreter uses runs as written; none needed a computable
replacement. The bridging lemmas, all proved (no `sorry`, no axioms beyond Lean's standard ones):

| Lemma (`Reference.`) | Statement |
| --- | --- |
| `isBlocked_iff`, `isReady_iff` | `Goal.IsBlocked` and `Goal.IsReady` unfold to their definitions. They are not `@[expose]`d, so the reference states them with `import all` and derives decidability from them. |
| `key?_eq_some_iff`, `key?_eq_none_iff`, `key?_val` | Membership lookup agrees with `Finset` membership. |
| `run_addDependencyEdge` | Between existing goals, the command is `Backlog.addDependency` or a cycle refusal, decided by `Relation.ReflTransGen` on the spec's dependency relation. |
| `run_setParent` | Between existing goals, the command is `Backlog.setParent` or a cycle refusal. |
| `run_setStatus`, `run_setStatus_missing` | The command is `updateGoal` on an existing goal and a `goalNotFound` refusal otherwise. |
| `mem_blocks_iff`, `mem_parents_iff`, `mem_nextGoals_iff`, `mem_finishedWithUnfinishedChild_iff` | The `state` lists contain exactly the dependency edges, the `IsChildOf` links, the `IsReady` goals and the `FinishedWithUnfinishedChild` goals. |
| `isBlocked_iff_unfinished_requisite` | A goal is blocked exactly when a direct requisite is unfinished. |

`spec/WhorlytailReference/Examples.lean` evaluates, at build time, the spec definitions the core has
no counterpart for yet: `Cycle.status`, `Track.cycleAt?` (through `Fintype.choose`), and
`Goal.startBy` and `Goal.finishBy` (through `WellFounded.fix`). All of them run as written.

## Former divergences

The first differential run found four places where the core disagreed with the spec. The core
now follows the spec in all four, and each one is an agreement test in the suite's
`former divergences` group. The property `agrees with the spec on every step` runs 1000 random
sequences over all four statuses and compares every outcome and every state, with no masking.

D1 to D3 had one root cause: the core treated "a finished parent has an unfinished child" as a
hard invariant. Like the spec, the core now reports it as a soft warning,
`finishedWithUnfinishedChild`, which the suite compares with the spec's
`Goal.FinishedWithUnfinishedChild`.

| Id | Repro (pool indices) | Old core behaviour | Spec and current core |
| --- | --- | --- | --- |
| D1 | `setGoal 0; setGoal 1; setParent 1 0; setStatus completed 0` | Goal 1 was cancelled. | Goal 1 stays `needsAction`; goal 0 is warned about. |
| D2 | `setGoal 0; setGoal 1; setParent 1 0; setStatus completed 1; setStatus completed 0; setStatus needsAction 1` | Refused: unfinished child. | Accepted; goal 0 is warned about. |
| D3 | `setGoal 0; setGoal 1; setStatus completed 0; setParent 1 0` | Refused: unfinished child. | Accepted; goal 0 is warned about. |
| D4 | `setGoal 0; setGoal 1; setGoal 2; addDependencyEdge 0 1; addDependencyEdge 1 2; setStatus completed 1` | Next goals `[0]`: goal 0 reached goal 2 through finished goal 1. | Next goals `[0, 2]`: a finished goal blocks nothing. |

For D4, `Reference.isBlocked_iff_unfinished_requisite` proves that a goal is blocked exactly when
one of its direct requisites is unfinished. The core's `nextGoals` implements that form.

## Inventory

Status key: **tested** means the differential suite compares it; **laws-tested** means the core has a counterpart whose laws are
property-tested in Haskell, with nothing for the reference to compare (it computes on ℤ); **gap** means the core has no counterpart yet; **n/a** means proof
infrastructure with nothing to compare.

### Carrier assumptions

| Spec item | Assumption | Computable | Haskell counterpart | Test strategy | Status |
| --- | --- | --- | --- | --- | --- |
| `Domain` (`Domain.lean`) | Bundles `κ σ ι τ δ` with the instances below. | yes | none; the core fixes its carriers | Reference domain instantiates it | gap |
| `Uid ι` (`Id.lean`) | `DecidableEq ι` | yes | `Uid a = Uid UUID` with `Eq`, `Ord` | Pool bijection UUID ↔ ℕ | tested |
| `Calendar κ σ` (`Calendar.lean`) | `Fintype σ`, `LinearOrder σ`; `σ` an `outParam`; larger scale is a longer cadence | yes | none | Haskell properties once a scale type exists | gap |
| `Instant τ` (`Instant.lean`) | Total preorder with decidable `≤`; no `=` on instants. Meets live in `Moment τ`, the instants up to equivalence | yes | `Zoned` (instant plus zone) in `Whorlytail.Time`, compared only with `atOrBefore` and `sameMoment`; it has no `Eq` or `Ord` | `TimeSpec` properties: reflexive, transitive, total, the zone does not change the order; equivalent values are not equal | laws-tested |
| `Duration δ` (`Time.lean`) | `Preorder δ`, `OrderBot δ`, `DecidableLE δ`; equivalence is `AntisymmRel (≤)` | yes | none | Properties: preorder laws, `⊥ ≤ d` | gap |
| `Time τ δ` `after` | `(δ × τ) →o τ`: monotone in both arguments | yes | none | Property: monotone in each argument | gap |
| `Time.after_strict` | `after (d, t)` is equivalent to `t` exactly when `d ≈ ⊥` | yes | none | Property | gap |
| `Time` `residual` | `(δᵒᵈ × τ) →o τ`: antitone in `d`, monotone in `t` | yes | none | Property | gap |
| `Time.after_residual` | Galois connection: `after (d, s) ≤ t ↔ s ≤ residual (d, t)` | yes | none | Property over random `d s t` | gap |

Each remaining "gap" row becomes one Hedgehog property once the core has the matching type. Two
points:

- `Instant` is a total preorder, so a zoned date-time compared by instant alone is lawful even
  though two values can share an instant and differ in zone. `WhorlytailReference/Zoned.lean`
  builds such a model and checks that its schedule matches the integer one. The Haskell `Zoned`
  follows it: equality of instants is never used, and `Zoned` has no `Eq` or `Ord` to misuse.
  How zones enter dates, and how wall-clock times become instants, is in `time-zones.md`.
- `Duration` needs no addition, but `after` must be monotone in the duration. Calendar durations
  such as "one month" do not compare with fixed ones such as "30 days" by a single shift, so a
  mixed duration type needs a preorder that is honest about that.

### Goals and statuses

| Spec item | Assumption or meaning | Computable | Haskell counterpart | Test strategy | Status |
| --- | --- | --- | --- | --- | --- |
| `Goal.Payload` | `title`, `description : String` | yes | `GoalPayload` (`Text`) | Differential, including non-ASCII, quotes and newlines | tested |
| `Goal.Status` | `needsAction`, `inProgress`, `completed`, `cancelled` | yes | `GoalStatus` | Differential | tested |
| `Goal.Status.IsFinished` | `completed` and `cancelled` | yes | `isFinished` | Differential, through next goals | tested |
| `Goal` `due : Option τ` | Optional due instant | yes | none | — | gap |
| `Goal` `estimate : Option δ` | Optional lower-bound estimate | yes | none | — | gap |

### Backlog structure (`Backlog/Basic.lean`)

| Spec item | Assumption or meaning | Computable | Haskell counterpart | Test strategy | Status |
| --- | --- | --- | --- | --- | --- |
| `Backlog.goals` | `Finmap` from uid to goal | yes | `goals :: Map GoalId (GoalPayload, GoalStatus)` | Differential state | tested |
| `Backlog.dependency` | `Digraph` on keys; `Adj a b` is "a requires b" | yes | `blocks :: Map GoalId (Set GoalId)`, blocker to blocked | Differential state (edges flipped) | tested |
| `decidableDependency` | Edges decidable | yes | implicit | — | n/a |
| `deps_well_founded` | Dependencies acyclic | yes (Prop) | acyclicity check in `addDependencyEdge`, `fromParts` | Differential outcomes; core-only witness check | tested |
| `Backlog.parent?` | At most one parent per goal, carrying a dependency edge (parent requires child) | yes | `parents :: Map GoalId GoalId`; `fromParts` checks the edge | Differential state | tested |
| empty blocker sets | not representable | — | `fromParts` rejects `EmptyBlockSet` | Core tests only | n/a |
| `Requires`, `ImmediatelyBlocks`, `Blocks` | `Blocks` is `TransGen` of "unfinished blocker, dependent requires it" | yes | used only inside `nextGoals` | Differential, through next goals | tested |
| `IsBlocked`, `IsReady` | Ready is unfinished and not blocked | yes, via `isReady_iff` | `nextGoals` | Differential | tested |
| `NeedsAction`, `IsChildOf`, `Comprises`, `IsDescendantOf` | Derived relations | yes | none exported | — | gap |
| `FinishedWithUnfinishedChild` | Soft warning | yes | `finishedWithUnfinishedChild`, served by the `finishedWithUnfinishedChild` backlog query | Differential (core); the query is a thin wrapper, checked by an HTTP test | tested |
| `blocksWellFounded`, `not_blocks_self`, `blocks_trans`, `downstreamWellFounded` | Theorems | — | — | — | n/a |

### Backlog mutations (`Backlog/Mutations.lean`)

| Spec item | Precondition | Haskell counterpart | Test strategy | Status |
| --- | --- | --- | --- | --- |
| `addGoal` | uid fresh | `setGoal` on a new id | Differential | tested |
| `updateGoal` | target exists | `setGoal` on an existing id (payload), `setState` (status) | Differential | tested |
| `removeGoal` | target exists; drops incident edges and parent links into it | `removeGoal`, idempotent | Differential | tested |
| `addDependency` | no path from requisite to dependent, the empty path included | `addDependencyEdge`, refuses with a cycle witness | Differential, plus witness check | tested |
| `removeDependency` | none; clears the parent link the edge carried | `removeDependencyEdge`, idempotent | Differential | tested |
| `setParent` | no path from child to parent; overwrites the old parent and keeps the old edge | `setParent` | Differential | tested |
| `unsetParent` | none; keeps the dependency edge | `unsetParent`, idempotent | Differential | tested |
| `MutationLemmas.lean` | keys and adjacency after each mutation | — | Covered by the state comparison | n/a |
| none | — | `fromParts` validates stored parts | Core round-trip property; the spec has no counterpart, since its states are well-formed by construction | n/a |

### Cycles and tracks (`Cycle.lean`, `Track.lean`)

| Spec item | Meaning | Computable | Haskell counterpart | Test strategy | Status |
| --- | --- | --- | --- | --- | --- |
| `Cycle` | payload, `startTime < endTime` | yes | none | — | gap |
| `Cycle.relative`, `Cycle.status`, membership | half-open `[startTime, endTime)` | yes, checked in `Examples.lean` | none | Differential once cycles exist | gap |
| `Cycle.Overlaps`, `overlaps_of_common_point` | Overlap of half-open intervals | yes | none | — | gap |
| `Track` | payload, scale, cycles, pairwise non-overlapping | yes | none | — | gap |
| `addCycle`, `removeCycle`, `updateCycle` | Freshness and disjointness preconditions | yes | none | — | gap |
| `cycleAt?` | The unique cycle containing an instant, through `Fintype.choose` | yes, checked in `Examples.lean` | none | — | gap |

### Derived schedule (`Goal/Schedule.lean`)

| Spec item | Meaning | Computable | Haskell counterpart | Status |
| --- | --- | --- | --- | --- |
| `dueExt`, `estimateOrZero`, `afterExt`, `residualExt` | Missing due is `⊤`; missing estimate is `⊥` | yes | none | gap |
| `startBy`, `downstreamFinishBy`, `finishBy` | Latest start and finish as moments (`WithTop (Moment τ)`), through `WellFounded.fix`; any instant of the moment will do | yes, checked in `Examples.lean` | none | gap |
| `IsLate`, `Overdue`, `ShouldHaveStarted`, `HasClearance` | Lateness warnings | yes (decidable) | none | gap |

### Plans (`Plan.lean`)

The spec's `Plan` is tracks sorted by scale, a backlog, and a partial schedule of goals into
cycles. The server's per-plan database holds only the backlog, so everything here is a gap.

| Spec item | Meaning | Status |
| --- | --- | --- |
| `Plan.tracks`, `tracks_sorted` | Tracks in nondescending scale | gap |
| `Plan.scheduled?` | Each goal in at most one cycle | gap |
| `addTrack`, `removeTrack`, `updateTrack` | Reindex schedules; clear those into removed cycles | gap |
| `setSchedule`, `unsetSchedule` | Schedule a goal into a cycle | gap |
| `withBacklog` and the lifted backlog mutations | Keep each goal's schedule by uid | gap |
| `cycleOf?`, `trackOf?`, `scaleOf?`, `goalsInCycle` | Schedule queries | gap |
| `UnfinishedUnscheduled`, `ScheduledOnHigherTrackThanParent`, `ScheduledAfterStartBy`, `ScheduledPastFinishBy` | Soft warnings | gap |

### Proof infrastructure

`DecidableTransGen.lean`, `WellFounded.lean` and `Finmap.lean` provide decidability of
`TransGen` and `ReflTransGen` on finite carriers, well-foundedness on finite carriers, and `Finmap`
lemmas. The reference relies on them for every cycle check and readiness query. Nothing here
needs a Haskell counterpart.

### Counts

- Carrier assumptions: 9 rows. 1 is tested (`Uid`), 1 is laws-tested (`Instant`, through `Zoned`) and 7 are gaps, because the core
  has no duration or calendar types.
- Goals, statuses and backlog structure: 16 rows. 10 are tested, 3 are gaps and 3 are n/a.
- Backlog mutations: 9 rows. 7 are tested and 2 are n/a. Every mutation runs as written in Lean.
- Cycles, tracks, derived schedule and plans: 16 rows, all gaps.
- Divergences: none open. The core now follows the spec on all four found so far.
