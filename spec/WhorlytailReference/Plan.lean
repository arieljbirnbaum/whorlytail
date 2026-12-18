module

public import WhorlytailReference.Backlog
public import WhorlytailSpec.Cycle

/-!
# Reference plan interpreter

Runs the Haskell core's `Whorlytail.Plan` commands against a product-shaped plan state:
ordered track ids, plan-scoped cycle ids with Instant bounds, goal→cycle schedule, and dues.

Cycle membership and overlap use the spec's `Cycle` (half-open `[start, end)` and
`Cycle.Overlaps`). Track ids and cycle ids are `D.Uid` values (naturals in the reference
domain), independent of list position. Schedule rows name a cycle id only.

Dues are instants (`D.Instant`); the Haskell differential maps them to `Fixed` `DateTime`
values. Backlog commands are lifted through `withBacklog`, clearing schedule and due rows when
a goal disappears.
-/

public section

open scoped Cycle

variable {D : Domain}

namespace Reference

/-- A cycle as stored on the plan: membership track plus interval. -/
structure PlacedCycle (D : Domain) where
  track : D.Uid
  cycle : D.Cycle

/-- Product-shaped plan: tracks, cycles, schedule, dues, and the backlog. -/
structure Plan (D : Domain) where
  backlog : Backlog D
  /-- Display order of tracks. -/
  tracks : List D.Uid
  /-- Plan-scoped cycle id → placed cycle. -/
  cycles : List (D.Uid × PlacedCycle D)
  /-- Goal → cycle. -/
  schedule : List (D.Uid × D.Uid)
  /-- Goal → due instant. -/
  dues : List (D.Uid × D.Instant)

/-- Empty plan: no tracks, cycles, schedule, or dues. -/
def emptyPlan : Plan D where
  backlog := emptyBacklog
  tracks := []
  cycles := []
  schedule := []
  dues := []

/-- Look up a placed cycle by id. -/
def findCycle (plan : Plan D) (cycleId : D.Uid) : Option (PlacedCycle D) :=
  (plan.cycles.find? fun ⟨id, _⟩ => id = cycleId).map (·.2)

/-- Cycles currently on `trackId`. -/
def cyclesOnTrack (plan : Plan D) (trackId : D.Uid) : List (D.Uid × D.Cycle) :=
  plan.cycles.filterMap fun ⟨cycleId, placed⟩ =>
    if placed.track = trackId then some (cycleId, placed.cycle) else none

/-- Whether `interval` overlaps another cycle on `trackId`, ignoring `selfId`. -/
def overlappingOnTrack (plan : Plan D) (trackId : D.Uid) (selfId : D.Uid)
    (interval : D.Cycle) : Option (D.Uid × D.Cycle) :=
  (cyclesOnTrack plan trackId).find? fun ⟨otherId, other⟩ =>
    otherId ≠ selfId ∧ interval overlaps other

/-- Drop schedule and due rows whose goals are no longer in the backlog. -/
def retainGoalMaps (plan : Plan D) : Plan D :=
  { plan with
    schedule := plan.schedule.filter fun ⟨goal, _⟩ => goal ∈ plan.backlog.keys
    dues := plan.dues.filter fun ⟨goal, _⟩ => goal ∈ plan.backlog.keys }

/-- Apply a backlog change and drop orphaned schedule/due rows. -/
def withBacklog (plan : Plan D) (backlog : Backlog D) : Plan D :=
  retainGoalMaps { plan with backlog }

/-- Insert `item` at `index` in `[0, length]`. -/
def insertAt {α : Type} (index : Nat) (item : α) (xs : List α) : Option (List α) :=
  if index > xs.length then none
  else some (xs.take index ++ item :: xs.drop index)

/-- Move `item` to `index` in the list after removal (`[0, length-1]` when present). -/
def moveToIndex {α : Type} [DecidableEq α] (item : α) (index : Nat) (xs : List α) :
    Option (List α) :=
  if item ∉ xs then none
  else
    let without := xs.filter (· ≠ item)
    if index > without.length then none
    else some (without.take index ++ item :: without.drop index)

/-- Plan commands that match the Haskell `Whorlytail.Plan` API, plus backlog lifts. -/
inductive PlanCommand (D : Domain) where
  | backlog (command : Command D)
  | addTrack (track : D.Uid) (index : Nat)
  | removeTrack (track : D.Uid)
  | moveTrack (track : D.Uid) (index : Nat)
  | addCycle (track : D.Uid) (cycle : D.Uid) (startTime endTime : D.Instant)
  | removeCycle (cycle : D.Uid)
  | setCycleInterval (cycle : D.Uid) (startTime endTime : D.Instant)
  | moveCycle (cycle : D.Uid) (track : D.Uid)
  | setSchedule (goal : D.Uid) (cycle : D.Uid)
  | unsetSchedule (goal : D.Uid)
  | setDue (goal : D.Uid) (due : D.Instant)
  | unsetDue (goal : D.Uid)

/-- Refusals for plan mutations (plus backlog refusals). -/
inductive PlanRejection (D : Domain) where
  | backlog (rejection : Rejection D)
  | trackNotFound (track : D.Uid)
  | cycleNotFound (cycle : D.Uid)
  | cycleIntervalInvalid (startTime endTime : D.Instant)
  | cycleOverlap (track : D.Uid) (existingCycle : D.Uid) (attemptedCycle : D.Uid)
  | cycleAlreadyExists (cycle : D.Uid)
  | trackIndexInvalid (index : Nat)
  | trackNotEmpty (track : D.Uid)

/-- Build a well-formed cycle, or refuse. -/
def mkCycle (startTime endTime : D.Instant) : Except (PlanRejection D) D.Cycle :=
  if h : startTime < endTime then
    .ok ⟨startTime, endTime, h⟩
  else
    .error (.cycleIntervalInvalid startTime endTime)

/-- Apply a plan command. -/
def runPlan (plan : Plan D) : PlanCommand D → Except (PlanRejection D) (Plan D)
  | .backlog command =>
    match run plan.backlog command with
    | .ok backlog => .ok (withBacklog plan backlog)
    | .error rejection => .error (.backlog rejection)
  | .addTrack track index =>
    if track ∈ plan.tracks then
      .error (.trackIndexInvalid index)
    else
      match insertAt index track plan.tracks with
      | none => .error (.trackIndexInvalid index)
      | some tracks => .ok { plan with tracks }
  | .removeTrack track =>
    if track ∉ plan.tracks then
      .ok plan
    else if (cyclesOnTrack plan track).isEmpty then
      .ok { plan with tracks := plan.tracks.filter (· ≠ track) }
    else
      .error (.trackNotEmpty track)
  | .moveTrack track index =>
    if track ∉ plan.tracks then
      .error (.trackNotFound track)
    else
      match moveToIndex track index plan.tracks with
      | none => .error (.trackIndexInvalid index)
      | some tracks => .ok { plan with tracks }
  | .addCycle track cycleId startTime endTime => do
    unless track ∈ plan.tracks do
      throw (.trackNotFound track)
    let interval ← mkCycle startTime endTime
    if findCycle plan cycleId |>.isSome then
      throw (.cycleAlreadyExists cycleId)
    match overlappingOnTrack plan track cycleId interval with
    | some ⟨existingId, _⟩ =>
      throw (.cycleOverlap track existingId cycleId)
    | none =>
      pure
        { plan with
          cycles := plan.cycles ++ [(cycleId, ⟨track, interval⟩)] }
  | .removeCycle cycleId =>
    .ok
      { plan with
        cycles := plan.cycles.filter fun ⟨id, _⟩ => id ≠ cycleId
        schedule := plan.schedule.filter fun ⟨_, c⟩ => c ≠ cycleId }
  | .setCycleInterval cycleId startTime endTime => do
    match findCycle plan cycleId with
    | none => throw (.cycleNotFound cycleId)
    | some placed =>
      let interval ← mkCycle startTime endTime
      match overlappingOnTrack plan placed.track cycleId interval with
      | some ⟨existingId, _⟩ =>
        throw (.cycleOverlap placed.track existingId cycleId)
      | none =>
        pure
          { plan with
            cycles :=
              plan.cycles.map fun entry =>
                if entry.1 = cycleId then (cycleId, ⟨placed.track, interval⟩) else entry }
  | .moveCycle cycleId track => do
    match findCycle plan cycleId with
    | none => throw (.cycleNotFound cycleId)
    | some placed =>
      unless track ∈ plan.tracks do
        throw (.trackNotFound track)
      if placed.track = track then
        pure plan
      else
        match overlappingOnTrack plan track cycleId placed.cycle with
        | some ⟨existingId, _⟩ =>
          throw (.cycleOverlap track existingId cycleId)
        | none =>
          -- Append so plan-wide order stays recoverable from per-track snapshot lists.
          pure
            { plan with
              cycles :=
                (plan.cycles.filter fun ⟨id, _⟩ => id ≠ cycleId)
                  ++ [(cycleId, ⟨track, placed.cycle⟩)] }
  | .setSchedule goal cycleId =>
    if goal ∉ plan.backlog.keys then
      .error (.backlog (.goalNotFound goal))
    else if findCycle plan cycleId |>.isNone then
      .error (.cycleNotFound cycleId)
    else
      .ok
        { plan with
          schedule :=
            (plan.schedule.filter fun ⟨g, _⟩ => g ≠ goal) ++ [(goal, cycleId)] }
  | .unsetSchedule goal =>
    .ok { plan with schedule := plan.schedule.filter fun ⟨g, _⟩ => g ≠ goal }
  | .setDue goal due =>
    if goal ∉ plan.backlog.keys then
      .error (.backlog (.goalNotFound goal))
    else
      .ok
        { plan with
          dues := (plan.dues.filter fun ⟨g, _⟩ => g ≠ goal) ++ [(goal, due)] }
  | .unsetDue goal =>
    .ok { plan with dues := plan.dues.filter fun ⟨g, _⟩ => g ≠ goal }

variable [LinearOrder D.ι]

/-- Tracks in display order (already ordered). -/
def planTracks (plan : Plan D) : List D.Uid :=
  plan.tracks

/-- Cycles as `(cycleId, trackId, start, end)`, sorted by cycle id. -/
def planCycles (plan : Plan D) : List (D.Uid × D.Uid × D.Instant × D.Instant) :=
  let rows :=
    plan.cycles.map fun ⟨cycleId, placed⟩ =>
      (cycleId, placed.track, placed.cycle.startTime, placed.cycle.endTime)
  rows.mergeSort fun a b => a.1 ≤ b.1

/-- Schedule rows sorted by goal id. -/
def planSchedule (plan : Plan D) : List (D.Uid × D.Uid) :=
  plan.schedule.mergeSort fun a b => a.1 ≤ b.1

/-- Due rows sorted by goal id. -/
def planDues (plan : Plan D) : List (D.Uid × D.Instant) :=
  plan.dues.mergeSort fun a b => a.1 ≤ b.1

end Reference

end
