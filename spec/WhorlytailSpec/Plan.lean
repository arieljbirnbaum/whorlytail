module

public import Mathlib.Data.List.Sort
public import WhorlytailSpec.Calendar
public import WhorlytailSpec.Goal
public import WhorlytailSpec.Track

/-!
# Plans

Global container: a calendar, scale-ordered tracks, a backlog, and a
partial schedule of goals into cycles.
-/

/--
A plan over calendar kind `κ` / scales `σ`.

Tracks are nondescending in scale (larger = longer cadence; repeats allowed).
Further well-formedness of `scheduled?` comes later.
-/
public structure Plan {κ ι : Type} [DecidableEq ι] {σ τ δ : Type} [Calendar κ σ] [Instant τ]
    [Duration δ] [Time τ δ] where
  tracks : List (Track (κ := κ) (ι := ι) (σ := σ) (τ := τ))
  tracks_sorted : (tracks.map (·.scale)).SortedLE
  backlog : Backlog (ι := ι) (τ := τ) (δ := δ)
  scheduled? : (g : backlog.goals.keys) → Option (Σ i : Fin tracks.length, (tracks[i]).cycles.keys)

public section

variable {κ ι : Type} [DecidableEq ι] {σ τ δ : Type} [Calendar κ σ] [Instant τ] [Duration δ]
  [Time τ δ]
variable {plan : Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ)}

namespace Plan

/-- Rephrase a cycle key after the underlying track object is unchanged. -/
private def remapCycleKey {tracks tracks' : List (Track (κ := κ) (ι := ι) (σ := σ) (τ := τ))}
    {j : Fin tracks.length} {j' : Fin tracks'.length} (heq : tracks'[j'] = tracks[j])
    (c : (tracks[j]).cycles.keys) : (tracks'[j']).cycles.keys :=
  ⟨↑c, by
    rw [heq]; exact c.property⟩

private theorem map_eraseIdx (f : α → β) (l : List α) (n : Nat) :
    (l.eraseIdx n).map f = (l.map f).eraseIdx n := by
  induction l generalizing n with
  | nil => cases n <;> rfl
  | cons a l ih =>
    cases n with
    | zero => rfl
    | succ n => simp [List.eraseIdx, ih]

/-- Insert `track` at index `i`, given the result stays scale-sorted. -/
public def addTrack (i : Fin (plan.tracks.length + 1))
    (track : Track (κ := κ) (ι := ι) (σ := σ) (τ := τ))
    (hsorted : ((plan.tracks.insertIdx i track).map (·.scale)).SortedLE) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ) :=
  let tracks' := plan.tracks.insertIdx i.val track
  have hi : i.val ≤ plan.tracks.length := Nat.le_of_lt_succ i.isLt
  have hlen : tracks'.length = plan.tracks.length + 1 := List.length_insertIdx_of_le_length hi track
  { tracks := tracks'
    tracks_sorted := hsorted
    backlog := plan.backlog
    scheduled? := fun g =>
      match plan.scheduled? g with
      | none => none
      | some ⟨j, c⟩ =>
        if hlt : j.val < i.val then
          let j' : Fin tracks'.length :=
            ⟨j.val, by
              rw [hlen]; omega⟩
          have heq : tracks'[j'] = plan.tracks[j] := List.getElem_insertIdx_of_lt hlt j'.isLt
          some ⟨j', remapCycleKey heq c⟩
        else
          have hj' : j.val + 1 < tracks'.length := by
            rw [hlen]; omega
          let j' : Fin tracks'.length := ⟨j.val + 1, hj'⟩
          have heq : tracks'[j'] = plan.tracks[j] := by
            have hgt : i.val < j.val + 1 := by omega
            simpa [j', Nat.add_one_sub_one] using
              List.getElem_insertIdx_of_gt (l := plan.tracks) (x := track) hgt hj'
          some ⟨j', remapCycleKey heq c⟩ }

/-- Drop track `i`; clear schedules into it; reindex later tracks. -/
public def removeTrack (i : Fin plan.tracks.length) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ) :=
  let tracks' := plan.tracks.eraseIdx i.val
  have hlen : tracks'.length = plan.tracks.length - 1 := List.length_eraseIdx_of_lt i.isLt
  { tracks := tracks'
    tracks_sorted := by
      have hmap :=
        map_eraseIdx (fun t : Track (κ := κ) (ι := ι) (σ := σ) (τ := τ) => t.scale) plan.tracks
          i.val
      rw [hmap, List.sortedLE_iff_pairwise]
      exact plan.tracks_sorted.pairwise.eraseIdx i.val
    backlog := plan.backlog
    scheduled? := fun g =>
      match plan.scheduled? g with
      | none => none
      | some ⟨j, c⟩ =>
        if heq : j.val = i.val then none
        else
          if hlt : j.val < i.val then
            let j' : Fin tracks'.length :=
              ⟨j.val, by
                rw [hlen]; omega⟩
            have teq : tracks'[j'] = plan.tracks[j] := List.getElem_eraseIdx_of_lt j'.isLt hlt
            some ⟨j', remapCycleKey teq c⟩
          else
            have hj' : j.val - 1 < tracks'.length := by
              rw [hlen]; omega
            let j' : Fin tracks'.length := ⟨j.val - 1, hj'⟩
            have teq : tracks'[j'] = plan.tracks[j] := by
              have hge : i.val ≤ j.val - 1 := by omega
              have h := List.getElem_eraseIdx_of_ge (l := plan.tracks) (i := i.val) hj' hge
              change (plan.tracks.eraseIdx i.val)[j.val - 1] = plan.tracks[j]
              rw [h]
              congr 1
              omega
            some ⟨j', remapCycleKey teq c⟩ }

/--
Replace track `i` with `f old` in place, given the result stays scale-sorted.
Schedules into `i` whose cycle uid still exists are kept; others into `i` clear.
-/
public def updateTrack (i : Fin plan.tracks.length)
    (f : Track (κ := κ) (ι := ι) (σ := σ) (τ := τ) → Track (κ := κ) (ι := ι) (σ := σ) (τ := τ))
    (hsorted : ((plan.tracks.set i (f plan.tracks[i])).map (·.scale)).SortedLE) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ) :=
  let old := plan.tracks[i]
  let new := f old
  let tracks' := plan.tracks.set i.val new
  have hlen : tracks'.length = plan.tracks.length := List.length_set
  { tracks := tracks'
    tracks_sorted := by
      subst old
      subst new
      simpa [tracks', List.map_set] using hsorted
    backlog := plan.backlog
    scheduled? := fun g =>
      match plan.scheduled? g with
      | none => none
      | some ⟨j, c⟩ =>
        if hj : j.val = i.val then
          if hmem : ↑c ∈ new.cycles.keys then
            let j' : Fin tracks'.length :=
              ⟨i.val, by
                rw [hlen]; exact i.isLt⟩
            have heq : tracks'[j'] = new := by
              change tracks'[i.val] = new
              simp [tracks']
            some
              ⟨j',
                ⟨↑c, by
                  rw [heq]; exact hmem⟩⟩
          else none
        else
          let j' : Fin tracks'.length :=
            ⟨j.val, by
              rw [hlen]; exact j.isLt⟩
          have heq : tracks'[j'] = plan.tracks[j] := by
            change tracks'[j.val] = plan.tracks[j.val]
            simp [tracks', List.getElem_set_ne (Ne.symm hj)]
          some ⟨j', remapCycleKey heq c⟩ }

/-- Schedule link: `goal` is placed into `cycle` on track `trackIdx`. -/
public structure ScheduleLink where
  goal : plan.backlog.goals.keys
  trackIdx : Fin plan.tracks.length
  cycle : (plan.tracks[trackIdx]).cycles.keys

/-- Assign `goal` to a cycle (overwrites any previous schedule). -/
@[expose]
public def setSchedule (link : ScheduleLink (plan := plan)) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ)
    where
  tracks := plan.tracks
  tracks_sorted := plan.tracks_sorted
  backlog := plan.backlog
  scheduled? := fun g =>
    if (g : Uid ι) = (link.goal : Uid ι) then some ⟨link.trackIdx, link.cycle⟩
    else plan.scheduled? g

/-- Clear `goal`'s schedule (idempotent). -/
@[expose]
public def unsetSchedule (goal : plan.backlog.goals.keys) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ)
    where
  tracks := plan.tracks
  tracks_sorted := plan.tracks_sorted
  backlog := plan.backlog
  scheduled? := fun g => if (g : Uid ι) = (goal : Uid ι) then none else plan.scheduled? g

public theorem setSchedule_scheduled?_self (link : ScheduleLink (plan := plan)) :
    (plan.setSchedule link).scheduled? link.goal = some ⟨link.trackIdx, link.cycle⟩ :=
  ite_eq_left rfl

public theorem setSchedule_scheduled?_of_ne (link : ScheduleLink (plan := plan))
    (g : plan.backlog.goals.keys) (hne : (g : Uid ι) ≠ link.goal) :
    (plan.setSchedule link).scheduled? g = plan.scheduled? g :=
  ite_eq_right hne

public theorem unsetSchedule_scheduled?_self (goal : plan.backlog.goals.keys) :
    (plan.unsetSchedule goal).scheduled? goal = none :=
  ite_eq_left rfl

public theorem unsetSchedule_scheduled?_of_ne (goal : plan.backlog.goals.keys)
    (g : plan.backlog.goals.keys) (hne : (g : Uid ι) ≠ goal) :
    (plan.unsetSchedule goal).scheduled? g = plan.scheduled? g :=
  ite_eq_right hne

/-!
### Goal mutations

Each backlog operation lifts to the plan by `withBacklog`, which keeps every
goal's schedule by uid. Removing a goal drops its schedule with it.
-/

/--
Replace the backlog, keeping each goal's schedule by uid.
Goals absent from the old backlog start unscheduled.
-/
@[expose]
public def withBacklog (backlog' : Backlog (ι := ι) (τ := τ) (δ := δ)) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ) where
  tracks := plan.tracks
  tracks_sorted := plan.tracks_sorted
  backlog := backlog'
  scheduled? := fun g =>
    if hold : ↑g ∈ plan.backlog.goals.keys then plan.scheduled? ⟨↑g, hold⟩ else none

public theorem withBacklog_scheduled?_of_mem (backlog' : Backlog (ι := ι) (τ := τ) (δ := δ))
    (g : backlog'.goals.keys) (hold : ↑g ∈ plan.backlog.goals.keys) :
    (plan.withBacklog backlog').scheduled? g = plan.scheduled? ⟨↑g, hold⟩ :=
  dite_eq_left hold

public theorem withBacklog_scheduled?_of_not_mem (backlog' : Backlog (ι := ι) (τ := τ) (δ := δ))
    (g : backlog'.goals.keys) (hnew : ↑g ∉ plan.backlog.goals.keys) :
    (plan.withBacklog backlog').scheduled? g = none :=
  dite_eq_right hnew

/-- Add a fresh goal under a caller-supplied uid; it starts unscheduled. -/
@[expose]
public def addGoal (uid : Uid ι) (goal : Goal τ δ) (hfresh : uid ∉ plan.backlog.goals.keys) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ) :=
  plan.withBacklog (Backlog.addGoal (backlog := plan.backlog) uid goal hfresh)

public theorem addGoal_scheduled?_new (uid : Uid ι) (goal : Goal τ δ)
    (hfresh : uid ∉ plan.backlog.goals.keys)
    (hmem : uid ∈ (Backlog.addGoal (backlog := plan.backlog) uid goal hfresh).goals.keys) :
    (plan.addGoal uid goal hfresh).scheduled? ⟨uid, hmem⟩ = none :=
  withBacklog_scheduled?_of_not_mem _ ⟨uid, hmem⟩ hfresh

/-- Update an existing goal by applying `f`; its schedule is kept. -/
@[expose]
public def updateGoal (uid : Uid ι) (f : Goal τ δ → Goal τ δ)
    (hmem : uid ∈ plan.backlog.goals.keys) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ) :=
  plan.withBacklog (Backlog.updateGoal (backlog := plan.backlog) uid f hmem)

/-- Every goal keeps its schedule through `updateGoal`. -/
public theorem updateGoal_scheduled? (uid : Uid ι) (f : Goal τ δ → Goal τ δ)
    (hmem : uid ∈ plan.backlog.goals.keys)
    (g : (Backlog.updateGoal (backlog := plan.backlog) uid f hmem).goals.keys)
    (hold : ↑g ∈ plan.backlog.goals.keys) :
    (plan.updateGoal uid f hmem).scheduled? g = plan.scheduled? ⟨↑g, hold⟩ :=
  withBacklog_scheduled?_of_mem _ g hold

/-- Remove a goal together with its dependencies, parent links into it, and its schedule. -/
@[expose]
public def removeGoal (uid : Uid ι) (hmem : uid ∈ plan.backlog.goals.keys) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ) :=
  plan.withBacklog (Backlog.removeGoal (backlog := plan.backlog) uid hmem)

/-- Every goal remaining after `removeGoal` keeps its schedule. -/
public theorem removeGoal_scheduled? (uid : Uid ι) (hmem : uid ∈ plan.backlog.goals.keys)
    (g : (Backlog.removeGoal (backlog := plan.backlog) uid hmem).goals.keys)
    (hold : ↑g ∈ plan.backlog.goals.keys) :
    (plan.removeGoal uid hmem).scheduled? g = plan.scheduled? ⟨↑g, hold⟩ :=
  withBacklog_scheduled?_of_mem _ g hold

/-- Add a dependency edge that closes no cycle; schedules are kept. -/
@[expose]
public def addDependency (e : Backlog.Dependency (backlog := plan.backlog))
    (hacyclic : ¬Relation.ReflTransGen plan.backlog.dependency.Adj e.requisite e.dependent) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ) :=
  plan.withBacklog (Backlog.addDependency (backlog := plan.backlog) e hacyclic)

/-- Remove a dependency edge (and the parent link it carried, if any); schedules are kept. -/
@[expose]
public def removeDependency (e : Backlog.Dependency (backlog := plan.backlog)) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ) :=
  plan.withBacklog (Backlog.removeDependency (backlog := plan.backlog) e)

/-- Set a child's parent (adding the dependency if needed); schedules are kept. -/
@[expose]
public def setParent (link : Backlog.ParentLink (backlog := plan.backlog))
    (hacyclic : ¬Relation.ReflTransGen plan.backlog.dependency.Adj link.child link.parent) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ) :=
  plan.withBacklog (Backlog.setParent (backlog := plan.backlog) link hacyclic)

/-- Clear a child's parent link, keeping the dependency edge; schedules are kept. -/
@[expose]
public def unsetParent (child : plan.backlog.goals.keys) :
    Plan (κ := κ) (ι := ι) (σ := σ) (τ := τ) (δ := δ) :=
  plan.withBacklog (Backlog.unsetParent (backlog := plan.backlog) child)

/-!
### Goal–cycle relations
-/

/-- The cycle `g` is scheduled into, if any. -/
@[expose]
public def cycleOf (g : plan.backlog.goals.keys) : Option (Cycle τ) :=
  (plan.scheduled? g).map fun ⟨i, c⟩ => lookup (plan.tracks[i]).cycles c

/-- The index of the track `g` is scheduled on, if any. -/
@[expose]
public def trackOf (g : plan.backlog.goals.keys) : Option (Fin plan.tracks.length) :=
  (plan.scheduled? g).map Sigma.fst

/-- The scale of the track `g` is scheduled on, if any. -/
@[expose]
public def scaleOf (g : plan.backlog.goals.keys) : Option σ :=
  (plan.scheduled? g).map fun ⟨i, _⟩ => (plan.tracks[i]).scale

/-- The goals scheduled into cycle `c` of track `i`. -/
@[expose]
public def goalsInCycle (i : Fin plan.tracks.length) (c : (plan.tracks[i]).cycles.keys) :
    Finset plan.backlog.goals.keys :=
  Finset.univ.filter fun g => plan.scheduled? g = some ⟨i, c⟩

public theorem mem_goalsInCycle (i : Fin plan.tracks.length) (c : (plan.tracks[i]).cycles.keys)
    (g : plan.backlog.goals.keys) :
    g ∈ plan.goalsInCycle i c ↔ plan.scheduled? g = some ⟨i, c⟩ := by
  simp [goalsInCycle]

/-!
### Goal–cycle warnings
-/

/-- Soft warning: `g` is unfinished and not scheduled into any cycle. -/
@[expose]
public def unfinishedUnscheduled (g : plan.backlog.goals.keys) : Prop :=
  Goal.isUnfinished g ∧ plan.scheduled? g = none

/--
Soft warning: `g` is scheduled on a track with a strictly larger index than its parent's track.
Tracks are sorted by nondescending scale, and larger scales are longer cadences, so a higher
track is at least as coarse; this is a child planned above its parent. Tracks are compared by
index rather than scale because several tracks may share a scale (a week track and a 2-week
sprint track). The same track does not warn.
-/
@[expose]
public def scheduledOnHigherTrackThanParent (g : plan.backlog.goals.keys) : Prop :=
  ∃ parent ∈ (plan.backlog.parent? g).map Subtype.val,
    ∃ childTrack ∈ plan.trackOf g, ∃ parentTrack ∈ plan.trackOf parent, parentTrack < childTrack

/--
Soft warning: `g`'s cycle starts after `startBy g`. Work on `g` begins no earlier than
its cycle, so under the lower-bound reading of estimates `g` is already late.
-/
@[expose]
public def scheduledAfterStartBy (g : plan.backlog.goals.keys) : Prop :=
  ∃ cycle ∈ plan.cycleOf g, Goal.startBy g < cycle.startTime

/--
Soft warning: `g`'s cycle ends after `finishBy g`. A cycle is the half-open
`[startTime, endTime)`, so work inside it finishes by `endTime` at the latest, and a cycle
ending exactly at `finishBy g` does not warn. This flags risk rather than certain
lateness: `g` may still finish early in its cycle.
-/
@[expose]
public def scheduledPastFinishBy (g : plan.backlog.goals.keys) : Prop :=
  ∃ cycle ∈ plan.cycleOf g, Goal.finishBy g < cycle.endTime

public instance decidableUnfinishedUnscheduled (g : plan.backlog.goals.keys) :
    Decidable (plan.unfinishedUnscheduled g) :=
  inferInstanceAs <| Decidable (Goal.isUnfinished g ∧ plan.scheduled? g = none)

public instance decidableScheduledAfterStartBy (g : plan.backlog.goals.keys) :
    Decidable (plan.scheduledAfterStartBy g) :=
  inferInstanceAs <|
    Decidable (∃ cycle ∈ plan.cycleOf g, Goal.startBy g < cycle.startTime)

public instance decidableScheduledPastFinishBy (g : plan.backlog.goals.keys) :
    Decidable (plan.scheduledPastFinishBy g) :=
  inferInstanceAs <|
    Decidable (∃ cycle ∈ plan.cycleOf g, Goal.finishBy g < cycle.endTime)

public instance decidableScheduledOnHigherTrackThanParent (g : plan.backlog.goals.keys) :
    Decidable (plan.scheduledOnHigherTrackThanParent g) :=
  inferInstanceAs <|
    Decidable
      (∃ parent ∈ (plan.backlog.parent? g).map Subtype.val,
        ∃ childTrack ∈ plan.trackOf g, ∃ parentTrack ∈ plan.trackOf parent,
          parentTrack < childTrack)

end Plan

end
