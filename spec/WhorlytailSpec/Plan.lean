module

public import WhorlytailSpec.Backlog.Mutations
public import WhorlytailSpec.Domain
public import WhorlytailSpec.Track

/-!
# Plans

Global container: tracks, a backlog, and a partial schedule of goals into cycles.
A schedule can only point at a cycle that exists on a track.
-/

public section

/-- A plan over the carrier types of `D`: tracks, a backlog, and where each goal is placed. -/
structure Plan (D : Domain) where
  tracks : List (Track D)
  backlog : Backlog D
  scheduled? : (g : backlog.keys) → Option (Σ i : Fin tracks.length, (tracks[i]).cycles.keys)

variable {D : Domain} {plan : Plan D}

namespace Plan

/-- Rephrase a cycle key after the underlying track object is unchanged. -/
private def remapCycleKey {tracks tracks' : List (Track D)}
    {j : Fin tracks.length} {j' : Fin tracks'.length} (heq : tracks'[j'] = tracks[j])
    (c : (tracks[j]).cycles.keys) : (tracks'[j']).cycles.keys :=
  ⟨↑c, by
    rw [heq]; exact c.property⟩

/--
Rebuild the schedule for replacement tracks `tracks'`: `move j c` is where a schedule into cycle
`c` of old track `j` lands, or `none` to clear it.
-/
private def moveSchedules (tracks' : List (Track D))
    (move :
      (j : Fin plan.tracks.length) → (plan.tracks[j]).cycles.keys →
        Option (Σ j' : Fin tracks'.length, (tracks'[j']).cycles.keys))
    (g : plan.backlog.keys) : Option (Σ j' : Fin tracks'.length, (tracks'[j']).cycles.keys) :=
  (plan.scheduled? g).bind fun ⟨j, c⟩ => move j c

/-- Insert `track` at index `i`. Schedules into existing tracks are reindexed. -/
def addTrack (i : Fin (plan.tracks.length + 1)) (track : Track D) : Plan D :=
  let tracks' := plan.tracks.insertIdx i.val track
  have hi : i.val ≤ plan.tracks.length := Nat.le_of_lt_succ i.isLt
  have hlen : tracks'.length = plan.tracks.length + 1 := List.length_insertIdx_of_le_length hi track
  { tracks := tracks'
    backlog := plan.backlog
    scheduled? :=
      plan.moveSchedules tracks' fun j c =>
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
def removeTrack (i : Fin plan.tracks.length) : Plan D :=
  let tracks' := plan.tracks.eraseIdx i.val
  have hlen : tracks'.length = plan.tracks.length - 1 := List.length_eraseIdx_of_lt i.isLt
  { tracks := tracks'
    backlog := plan.backlog
    scheduled? :=
      plan.moveSchedules tracks' fun j c =>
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
Replace track `i` with `f old` in place.
Schedules into `i` whose cycle uid still exists are kept; others into `i` clear.
-/
def updateTrack (i : Fin plan.tracks.length) (f : Track D → Track D) : Plan D :=
  let old := plan.tracks[i]
  let new := f old
  let tracks' := plan.tracks.set i.val new
  have hlen : tracks'.length = plan.tracks.length := List.length_set
  { tracks := tracks'
    backlog := plan.backlog
    scheduled? :=
      plan.moveSchedules tracks' fun j c =>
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
structure ScheduleLink (plan : Plan D) where
  goal : plan.backlog.keys
  trackIdx : Fin plan.tracks.length
  cycle : (plan.tracks[trackIdx]).cycles.keys

/-- Assign `goal` to a cycle (overwrites any previous schedule). -/
@[expose]
def setSchedule (link : plan.ScheduleLink) : Plan D where
  tracks := plan.tracks
  backlog := plan.backlog
  scheduled? := fun g =>
    if g = link.goal then some ⟨link.trackIdx, link.cycle⟩
    else plan.scheduled? g

/-- Clear `goal`'s schedule (idempotent). -/
@[expose]
def unsetSchedule (goal : plan.backlog.keys) : Plan D where
  tracks := plan.tracks
  backlog := plan.backlog
  scheduled? := fun g => if g = goal then none else plan.scheduled? g

theorem setSchedule_scheduled?_self (link : plan.ScheduleLink) :
    (plan.setSchedule link).scheduled? link.goal = some ⟨link.trackIdx, link.cycle⟩ :=
  ite_eq_left rfl

theorem setSchedule_scheduled?_of_ne (link : plan.ScheduleLink)
    (g : plan.backlog.keys) (hne : g ≠ link.goal) :
    (plan.setSchedule link).scheduled? g = plan.scheduled? g :=
  ite_eq_right hne

theorem unsetSchedule_scheduled?_self (goal : plan.backlog.keys) :
    (plan.unsetSchedule goal).scheduled? goal = none :=
  ite_eq_left rfl

theorem unsetSchedule_scheduled?_of_ne (goal : plan.backlog.keys)
    (g : plan.backlog.keys) (hne : g ≠ goal) :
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
def withBacklog (backlog' : Backlog D) : Plan D where
  tracks := plan.tracks
  backlog := backlog'
  scheduled? := fun g =>
    if hold : ↑g ∈ plan.backlog.keys then plan.scheduled? ⟨↑g, hold⟩ else none

theorem withBacklog_scheduled?_of_mem (backlog' : Backlog D)
    (g : backlog'.keys) (hold : ↑g ∈ plan.backlog.keys) :
    (plan.withBacklog backlog').scheduled? g = plan.scheduled? ⟨↑g, hold⟩ :=
  dite_eq_left hold

theorem withBacklog_scheduled?_of_not_mem (backlog' : Backlog D)
    (g : backlog'.keys) (hnew : ↑g ∉ plan.backlog.keys) :
    (plan.withBacklog backlog').scheduled? g = none :=
  dite_eq_right hnew

/-- Add a fresh goal under a caller-supplied uid; it starts unscheduled. -/
@[expose]
def addGoal (uid : D.Uid) (goal : D.Goal) (hfresh : uid ∉ plan.backlog.keys) : Plan D :=
  plan.withBacklog (plan.backlog.addGoal uid goal hfresh)

theorem addGoal_scheduled?_new (uid : D.Uid) (goal : D.Goal)
    (hfresh : uid ∉ plan.backlog.keys)
    (hmem : uid ∈ (plan.backlog.addGoal uid goal hfresh).keys) :
    (plan.addGoal uid goal hfresh).scheduled? ⟨uid, hmem⟩ = none :=
  withBacklog_scheduled?_of_not_mem _ ⟨uid, hmem⟩ hfresh

/-- Update an existing goal by applying `f`; its schedule is kept. -/
@[expose]
def updateGoal (target : plan.backlog.keys) (f : D.Goal → D.Goal) : Plan D :=
  plan.withBacklog (plan.backlog.updateGoal target f)

/-- Every goal keeps its schedule through `updateGoal`. -/
theorem updateGoal_scheduled? (target : plan.backlog.keys) (f : D.Goal → D.Goal)
    (g : (plan.backlog.updateGoal target f).keys)
    (hold : ↑g ∈ plan.backlog.keys) :
    (plan.updateGoal target f).scheduled? g = plan.scheduled? ⟨↑g, hold⟩ :=
  withBacklog_scheduled?_of_mem _ g hold

/-- Remove a goal together with its dependencies, parent links into it, and its schedule. -/
@[expose]
def removeGoal (target : plan.backlog.keys) : Plan D :=
  plan.withBacklog (plan.backlog.removeGoal target)

/-- Every goal remaining after `removeGoal` keeps its schedule. -/
theorem removeGoal_scheduled? (target : plan.backlog.keys)
    (g : (plan.backlog.removeGoal target).keys)
    (hold : ↑g ∈ plan.backlog.keys) :
    (plan.removeGoal target).scheduled? g = plan.scheduled? ⟨↑g, hold⟩ :=
  withBacklog_scheduled?_of_mem _ g hold

/-- Add a dependency edge that closes no cycle; schedules are kept. -/
@[expose]
def addDependency (e : plan.backlog.Dependency)
    (hacyclic : ¬Relation.ReflTransGen plan.backlog.dependency.Adj e.requisite e.dependent) :
    Plan D :=
  plan.withBacklog (plan.backlog.addDependency e hacyclic)

/-- Remove a dependency edge (and the parent link it carried, if any); schedules are kept. -/
@[expose]
def removeDependency (e : plan.backlog.Dependency) : Plan D :=
  plan.withBacklog (plan.backlog.removeDependency e)

/-- Set a child's parent (adding the dependency if needed); schedules are kept. -/
@[expose]
def setParent (link : plan.backlog.ParentLink)
    (hacyclic : ¬Relation.ReflTransGen plan.backlog.dependency.Adj link.child link.parent) :
    Plan D :=
  plan.withBacklog (plan.backlog.setParent link hacyclic)

/-- Clear a child's parent link, keeping the dependency edge; schedules are kept. -/
@[expose]
def unsetParent (child : plan.backlog.keys) : Plan D :=
  plan.withBacklog (plan.backlog.unsetParent child)

/-!
### Goal–cycle relations
-/

/-- The cycle `g` is scheduled into, if any. -/
@[expose]
def cycleOf? (g : plan.backlog.keys) : Option D.Cycle :=
  (plan.scheduled? g).map fun ⟨i, c⟩ => (plan.tracks[i]).cycles.get c

/-- The index of the track `g` is scheduled on, if any. -/
@[expose]
def trackOf? (g : plan.backlog.keys) : Option (Fin plan.tracks.length) :=
  (plan.scheduled? g).map Sigma.fst

/-- The goals scheduled into cycle `c` of track `i`. -/
@[expose]
def goalsInCycle (i : Fin plan.tracks.length) (c : (plan.tracks[i]).cycles.keys) :
    Finset plan.backlog.keys :=
  Finset.univ.filter fun g => plan.scheduled? g = some ⟨i, c⟩

theorem mem_goalsInCycle (i : Fin plan.tracks.length) (c : (plan.tracks[i]).cycles.keys)
    (g : plan.backlog.keys) :
    g ∈ plan.goalsInCycle i c ↔ plan.scheduled? g = some ⟨i, c⟩ := by
  simp [goalsInCycle]

end Plan

end
