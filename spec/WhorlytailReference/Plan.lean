module

public import Mathlib.Data.Finset.Max
public import Mathlib.Data.Finset.Sort
public import WhorlytailReference.Backlog
public import WhorlytailSpec.Plan

/-!
# Reference plan interpreter

Runs the Haskell core's `Whorlytail.Plan` commands against the formal `Plan` mutations from
`WhorlytailSpec.Plan`. The interpreter decides each precondition (membership, index bounds,
interval well-formedness, overlap) and either applies the spec mutation or reports which check
failed.

Where the Haskell API is idempotent (`removeTrack` / `removeCycle` / `unsetSchedule` /
`unsetDue` on a missing target), a failed membership check is a no-op instead of a rejection.

State projections for the differential suite keep track order and sort cycles, schedule and
dues by uid.
-/

public section

open scoped Cycle
variable {D : Domain}

namespace Reference

/-- The formal plan carrier. -/
abbrev Plan (D : Domain) :=
  _root_.Plan D

/-- Empty plan: no tracks, cycles, schedule, or dues. -/
def emptyPlan : Plan D where
  backlog := emptyBacklog
  tracks := []
  tracks_nodup := List.nodup_nil
  cycles := ∅
  cycleOrder := []
  cycleOrder_nodup := List.nodup_nil
  mem_cycleOrder_iff := fun _ => by simp
  cycles_on_tracks := fun c => absurd c.property (by simp)
  no_overlaps := fun {c1} => absurd c1.property (by simp)
  scheduled? := fun _ => none
  due? := fun _ => none

/-- Look up a cycle key by id. -/
def cycleKey? (plan : Plan D) (cycleId : D.Uid) : Option plan.cycles.keys :=
  if h : cycleId ∈ plan.cycles.keys then some ⟨cycleId, h⟩ else none

/-- Look up a track as a membership proof. -/
def trackMem? (plan : Plan D) (trackId : D.Uid) : Option { t // t ∈ plan.tracks } :=
  if h : trackId ∈ plan.tracks then some ⟨trackId, h⟩ else none

/-- True when `cycleId` on `trackId` overlaps `interval`, ignoring `selfId`. -/
def overlapsAs (plan : Plan D) (trackId : D.Uid) (selfId : D.Uid) (interval : D.Cycle)
    (cycleId : D.Uid) : Bool :=
  if h : cycleId ∈ plan.cycles.keys then
    decide
      (cycleId ≠ selfId ∧
        (plan.cycles.get ⟨cycleId, h⟩).track = trackId ∧
        interval overlaps (plan.cycles.get ⟨cycleId, h⟩).cycle)
  else
    false

/--
Earliest-inserted overlapping cycle id on `trackId`, ignoring `selfId`, if any.

Walks `cycleOrder` (same as the Haskell core) so `cycleOverlap` witnesses match insertion order.
-/
def findOverlap (plan : Plan D) (trackId : D.Uid) (selfId : D.Uid) (interval : D.Cycle) :
    Option D.Uid :=
  plan.cycleOrder.find? (overlapsAs plan trackId selfId interval)

theorem findOverlap_eq_none_iff (plan : Plan D) (trackId : D.Uid) (selfId : D.Uid)
    (interval : D.Cycle) :
    findOverlap plan trackId selfId interval = none ↔
      ¬_root_.Plan.OverlapsOnTrack (plan := plan) trackId selfId interval := by
  simp only [findOverlap, List.find?_eq_none]
  constructor
  · intro h ⟨c, hne, htrack, hov⟩
    have hord : ↑c ∈ plan.cycleOrder := (plan.mem_cycleOrder_iff ↑c).mpr c.property
    have hfalse : ¬overlapsAs plan trackId selfId interval ↑c = true := h ↑c hord
    simp [overlapsAs, c.property] at hfalse
    exact hfalse hne htrack hov
  · intro hnov cycleId hord ht
    simp only [overlapsAs] at ht
    split at ht
    · next hmem =>
      have hp := of_decide_eq_true ht
      exact hnov ⟨⟨cycleId, hmem⟩, hp.1, hp.2.1, hp.2.2⟩
    · exact Bool.noConfusion ht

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
  if h : startTime < endTime then .ok ⟨startTime, endTime, h⟩
  else .error (.cycleIntervalInvalid startTime endTime)

/-- Apply a plan command through the matching spec mutation. -/
def runPlan (plan : Plan D) : PlanCommand D → Except (PlanRejection D) (Plan D)
  | .backlog command =>
    match run plan.backlog command with
    | .ok backlog => .ok (plan.withBacklog backlog)
    | .error rejection => .error (.backlog rejection)
  | .addTrack track index =>
    if hmem : track ∈ plan.tracks then .error (.trackIndexInvalid index)
    else
      if hlt : index < plan.tracks.length + 1 then .ok (plan.addTrack ⟨index, hlt⟩ track hmem)
      else .error (.trackIndexInvalid index)
  | .removeTrack track =>
    match trackMem? plan track with
    | none => .ok plan
    | some t =>
      if h : ∀ c : plan.cycles.keys, (plan.cycles.get c).track ≠ t.val then
        .ok (plan.removeTrack t h)
      else .error (.trackNotEmpty track)
  | .moveTrack track index =>
    match trackMem? plan track with
    | none => .error (.trackNotFound track)
    | some t =>
      if hidx : index < plan.tracks.length then .ok (plan.moveTrack t ⟨index, hidx⟩)
      else .error (.trackIndexInvalid index)
  | .addCycle track cycleId startTime endTime => do
    let t ←
      match trackMem? plan track with
      | some t =>
        pure t
      | none =>
        throw (.trackNotFound track)
    let interval ← mkCycle startTime endTime
    if hmem : cycleId ∈ plan.cycles.keys then
      throw (.cycleAlreadyExists cycleId)
    else
      match hov : findOverlap plan t.val cycleId interval with
      | some existingId =>
        throw (.cycleOverlap track existingId cycleId)
      | none =>
        pure
            (plan.addCycle t cycleId interval hmem
              ((findOverlap_eq_none_iff plan t.val cycleId interval).mp hov))
  | .removeCycle cycleId =>
    match cycleKey? plan cycleId with
    | some c => .ok (plan.removeCycle c)
    | none => .ok plan
  | .setCycleInterval cycleId startTime endTime => do
    let c ←
      match cycleKey? plan cycleId with
      | some c =>
        pure c
      | none =>
        throw (.cycleNotFound cycleId)
    let interval ← mkCycle startTime endTime
    match hov : findOverlap plan (plan.cycles.get c).track c.val interval with
    | some existingId =>
      throw (.cycleOverlap (plan.cycles.get c).track existingId cycleId)
    | none =>
      pure
          (plan.setCycleInterval c interval
            ((findOverlap_eq_none_iff plan (plan.cycles.get c).track c.val interval).mp hov))
  | .moveCycle cycleId track => do
    let c ←
      match cycleKey? plan cycleId with
      | some c =>
        pure c
      | none =>
        throw (.cycleNotFound cycleId)
    let t ←
      match trackMem? plan track with
      | some t =>
        pure t
      | none =>
        throw (.trackNotFound track)
    -- Same-track moves are a no-op (matches the Haskell core); do not re-append on
    -- `cycleOrder`.
    if (plan.cycles.get c).track = t.val then
      pure plan
    else
      match hov : findOverlap plan t.val c.val (plan.cycles.get c).cycle with
      | some existingId =>
        throw (.cycleOverlap track existingId cycleId)
      | none =>
        -- Spec `moveCycle` appends on `cycleOrder` (matches the Haskell core).
        pure
            (plan.moveCycle c t
              ((findOverlap_eq_none_iff plan t.val c.val (plan.cycles.get c).cycle).mp hov))
  | .setSchedule goal cycleId =>
    match key? plan.backlog goal, cycleKey? plan cycleId with
    | some g, some c => .ok (plan.setSchedule ⟨g, c⟩)
    | none, _ => .error (.backlog (.goalNotFound goal))
    | some _, none => .error (.cycleNotFound cycleId)
  | .unsetSchedule goal =>
    match key? plan.backlog goal with
    | some g => .ok (plan.unsetSchedule g)
    | none => .ok plan
  | .setDue goal due =>
    match key? plan.backlog goal with
    | some g => .ok (plan.setDue g due)
    | none => .error (.backlog (.goalNotFound goal))
  | .unsetDue goal =>
    match key? plan.backlog goal with
    | some g => .ok (plan.unsetDue g)
    | none => .ok plan

theorem trackMem?_val (plan : Plan D) (t : { t // t ∈ plan.tracks }) :
    trackMem? plan t.val = some t := by simp [trackMem?, t.property]

theorem cycleKey?_val (plan : Plan D) (c : plan.cycles.keys) : cycleKey? plan c.val = some c := by
  simp [cycleKey?, c.property]

/-- Adding a fresh track at a valid index is the spec's `addTrack`. -/
theorem runPlan_addTrack (plan : Plan D) (track : D.Uid) (index : Fin (plan.tracks.length + 1))
    (hfresh : track ∉ plan.tracks) :
    runPlan plan (.addTrack track index.val) = .ok (plan.addTrack index track hfresh) := by
  simp [runPlan, hfresh, index.isLt]

/-- Removing a missing track is a no-op. -/
theorem runPlan_removeTrack_missing (plan : Plan D) (track : D.Uid)
    (hmissing : track ∉ plan.tracks) : runPlan plan (.removeTrack track) = .ok plan := by
  simp [runPlan, trackMem?, hmissing]

/-- Removing an empty track is the spec's `removeTrack`. -/
theorem runPlan_removeTrack_empty (plan : Plan D) (t : { t // t ∈ plan.tracks })
    (hempty : ∀ c : plan.cycles.keys, (plan.cycles.get c).track ≠ t.val) :
    runPlan plan (.removeTrack t.val) = .ok (plan.removeTrack t hempty) := by
  simp [runPlan, trackMem?_val, hempty]

/-- Unsetting a schedule on an existing goal is the spec's `unsetSchedule`. -/
theorem runPlan_unsetSchedule (plan : Plan D) (g : plan.backlog.keys) :
    runPlan plan (.unsetSchedule g.val) = .ok (plan.unsetSchedule g) := by simp [runPlan, key?_val]

/-- Unsetting a schedule on a missing goal is a no-op. -/
theorem runPlan_unsetSchedule_missing (plan : Plan D) (goal : D.Uid)
    (hmissing : goal ∉ plan.backlog.keys) : runPlan plan (.unsetSchedule goal) = .ok plan := by
  simp [runPlan, (key?_eq_none_iff plan.backlog goal).mpr hmissing]

/-- Setting a due on an existing goal is the spec's `setDue`. -/
theorem runPlan_setDue (plan : Plan D) (g : plan.backlog.keys) (due : D.Instant) :
    runPlan plan (.setDue g.val due) = .ok (plan.setDue g due) := by simp [runPlan, key?_val]

/-- Setting a due on a missing goal is refused. -/
theorem runPlan_setDue_missing (plan : Plan D) (goal : D.Uid) (due : D.Instant)
    (hmissing : goal ∉ plan.backlog.keys) :
    runPlan plan (.setDue goal due) = .error (.backlog (.goalNotFound goal)) := by
  simp [runPlan, (key?_eq_none_iff plan.backlog goal).mpr hmissing]

/-- Unsetting a due on an existing goal is the spec's `unsetDue`. -/
theorem runPlan_unsetDue (plan : Plan D) (g : plan.backlog.keys) :
    runPlan plan (.unsetDue g.val) = .ok (plan.unsetDue g) := by simp [runPlan, key?_val]

/-- Unsetting a due on a missing goal is a no-op. -/
theorem runPlan_unsetDue_missing (plan : Plan D) (goal : D.Uid)
    (hmissing : goal ∉ plan.backlog.keys) : runPlan plan (.unsetDue goal) = .ok plan := by
  simp [runPlan, (key?_eq_none_iff plan.backlog goal).mpr hmissing]

/-- Removing a missing cycle is a no-op. -/
theorem runPlan_removeCycle_missing (plan : Plan D) (cycleId : D.Uid)
    (hmissing : cycleId ∉ plan.cycles.keys) : runPlan plan (.removeCycle cycleId) = .ok plan := by
  simp [runPlan, cycleKey?, hmissing]

/-- Removing an existing cycle is the spec's `removeCycle`. -/
theorem runPlan_removeCycle (plan : Plan D) (c : plan.cycles.keys) :
    runPlan plan (.removeCycle c.val) = .ok (plan.removeCycle c) := by simp [runPlan, cycleKey?_val]

/-- Tracks in display order (already ordered). -/
def planTracks (plan : Plan D) : List D.Uid :=
  plan.tracks

variable [LinearOrder D.ι]

/-- Cycles as `(cycleId, trackId, start, end)`, sorted by cycle id. -/
def planCycles (plan : Plan D) : List (D.Uid × D.Uid × D.Instant × D.Instant) :=
  (plan.cycles.keys.sort (· ≤ ·)).attach.map fun cycleId =>
    let placed := plan.cycles.get ⟨cycleId.val, (Finset.mem_sort (· ≤ ·)).mp cycleId.property⟩
    (cycleId.val, placed.track, placed.cycle.startTime, placed.cycle.endTime)

/-- Schedule rows sorted by goal id. -/
def planSchedule (plan : Plan D) : List (D.Uid × D.Uid) :=
  (sortedKeys plan.backlog).filterMap fun g => (plan.scheduled? g).map fun c => (g.val, c.val)

/-- Due rows sorted by goal id. -/
def planDues (plan : Plan D) : List (D.Uid × D.Instant) :=
  (sortedKeys plan.backlog).filterMap fun g => (plan.due? g).map fun due => (g.val, due)

end Reference

end
