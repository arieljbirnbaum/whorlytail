module

public import Mathlib.Data.Fintype.Inv
public import Mathlib.Data.Fintype.Sets
public import Mathlib.Data.List.InsertIdx
public import Mathlib.Data.List.Perm.Basic
public import WhorlytailSpec.Backlog.Mutations
public import WhorlytailSpec.Domain
public import WhorlytailSpec.Finmap

/-!
# Plans

Global container: an ordered list of track ids, plan-scoped cycles (each on one track),
a backlog, a partial schedule of goals into cycles that exist, and optional dues.

Track identity is by uid, not by list position. Cycle identity is plan-scoped and stable
under `moveCycle`. Schedule rows name a cycle id only. Cycles on one track do not overlap.
-/

public section

open scoped Cycle

/-- A cycle as stored on the plan: membership track plus interval. -/
structure PlacedCycle (D : Domain) where
  track : D.Uid
  cycle : D.Cycle

/--
A plan over the carrier types of `D`: ordered tracks, plan-scoped cycles, a backlog,
where each goal is scheduled, and optional dues.
-/
structure Plan (D : Domain) where
  backlog : Backlog D
  /-- Display order of tracks; each id appears at most once. -/
  tracks : List D.Uid
  tracks_nodup : tracks.Nodup
  /-- Plan-scoped cycle id → track membership and interval. -/
  cycles : Finmap fun _ : D.Uid => PlacedCycle D
  /-- Insertion order of cycle ids (matches Haskell `cycleOrder`). -/
  cycleOrder : List D.Uid
  cycleOrder_nodup : cycleOrder.Nodup
  mem_cycleOrder_iff : ∀ id : D.Uid, id ∈ cycleOrder ↔ id ∈ cycles.keys
  cycles_on_tracks : ∀ c : cycles.keys, (cycles.get c).track ∈ tracks
  no_overlaps :
    ∀ {c1 c2 : cycles.keys},
      c1 ≠ c2 →
        (cycles.get c1).track = (cycles.get c2).track →
        ¬(cycles.get c1).cycle overlaps (cycles.get c2).cycle
  /-- Each goal in at most one cycle that exists. -/
  scheduled? : (g : backlog.keys) → Option cycles.keys
  /-- Each goal at most one due instant. -/
  due? : (g : backlog.keys) → Option D.Instant

variable {D : Domain} {plan : Plan D}

namespace Plan

/--
Rebuild the schedule for replacement cycles `cycles'`: `keep c` is where a schedule into
cycle `c` lands, or `none` to clear it.
-/
private def moveSchedules (cycles' : Finmap fun _ : D.Uid => PlacedCycle D)
    (keep : plan.cycles.keys → Option cycles'.keys) (g : plan.backlog.keys) : Option cycles'.keys :=
  (plan.scheduled? g).bind keep

/-- Insert `track` at index `i`. Cycles and schedules are unchanged. -/
@[expose]
def addTrack (i : Fin (plan.tracks.length + 1)) (track : D.Uid) (hfresh : track ∉ plan.tracks) :
    Plan D :=
  let tracks' := plan.tracks.insertIdx i.val track
  have hi : i.val ≤ plan.tracks.length := Nat.le_of_lt_succ i.isLt
  { backlog := plan.backlog
    tracks := tracks'
    tracks_nodup :=
      (List.perm_insertIdx track plan.tracks hi).nodup_iff.mpr
        (List.Nodup.cons hfresh plan.tracks_nodup)
    cycles := plan.cycles
    cycleOrder := plan.cycleOrder
    cycleOrder_nodup := plan.cycleOrder_nodup
    mem_cycleOrder_iff := plan.mem_cycleOrder_iff
    cycles_on_tracks := fun c =>
      List.subset_insertIdx plan.tracks i.val track (plan.cycles_on_tracks c)
    no_overlaps := plan.no_overlaps
    scheduled? := plan.scheduled?
    due? := plan.due? }

/-- Drop `track` when it holds no cycles. -/
@[expose]
def removeTrack (track : { t // t ∈ plan.tracks })
    (hempty : ∀ c : plan.cycles.keys, (plan.cycles.get c).track ≠ track.val) : Plan D :=
  let tracks' := plan.tracks.erase track.val
  { backlog := plan.backlog
    tracks := tracks'
    tracks_nodup := plan.tracks_nodup.erase track.val
    cycles := plan.cycles
    cycleOrder := plan.cycleOrder
    cycleOrder_nodup := plan.cycleOrder_nodup
    mem_cycleOrder_iff := plan.mem_cycleOrder_iff
    cycles_on_tracks := fun c => by
      have hmem := plan.cycles_on_tracks c
      have hne := hempty c
      exact (List.Nodup.mem_erase_iff plan.tracks_nodup).mpr ⟨hne, hmem⟩
    no_overlaps := plan.no_overlaps
    scheduled? := plan.scheduled?
    due? := plan.due? }

/-- Move `track` to `index` in the list after removing it (`0 ≤ index ≤ length - 1`). -/
@[expose]
def moveTrack (track : { t // t ∈ plan.tracks }) (index : Fin plan.tracks.length) : Plan D :=
  let without := plan.tracks.erase track.val
  have hlen : without.length = plan.tracks.length - 1 := List.length_erase_of_mem track.property
  have hidx : index.val ≤ without.length := by
    rw [hlen]; omega
  let tracks' := without.insertIdx index.val track.val
  { backlog := plan.backlog
    tracks := tracks'
    tracks_nodup :=
      (List.perm_insertIdx track.val without hidx).nodup_iff.mpr
        (List.Nodup.cons (plan.tracks_nodup.not_mem_erase) (plan.tracks_nodup.erase track.val))
    cycles := plan.cycles
    cycleOrder := plan.cycleOrder
    cycleOrder_nodup := plan.cycleOrder_nodup
    mem_cycleOrder_iff := plan.mem_cycleOrder_iff
    cycles_on_tracks := fun c => by
      have hmem := plan.cycles_on_tracks c
      by_cases ht : (plan.cycles.get c).track = track.val
      · rw [ht]
        exact (List.mem_insertIdx hidx).mpr (Or.inl rfl)
      · exact
          List.subset_insertIdx without index.val track.val <|
            (List.Nodup.mem_erase_iff plan.tracks_nodup).mpr ⟨ht, hmem⟩
    no_overlaps := plan.no_overlaps
    scheduled? := plan.scheduled?
    due? := plan.due? }

/-- Overlap of `interval` with another cycle on `trackId`, ignoring `selfId` if present. -/
@[expose]
def OverlapsOnTrack (trackId : D.Uid) (selfId : D.Uid) (interval : D.Cycle) : Prop :=
  ∃ c : plan.cycles.keys,
    ↑c ≠ selfId ∧ (plan.cycles.get c).track = trackId ∧ interval overlaps (plan.cycles.get c).cycle

instance decidableOverlapsOnTrack (trackId : D.Uid) (selfId : D.Uid) (interval : D.Cycle) :
    Decidable (OverlapsOnTrack (plan := plan) trackId selfId interval) :=
  inferInstanceAs
    (Decidable
      (∃ c : plan.cycles.keys,
        ↑c ≠ selfId ∧
          (plan.cycles.get c).track = trackId ∧ interval overlaps (plan.cycles.get c).cycle))

/-- Insert a fresh cycle on an existing track that does not overlap others on that track. -/
def addCycle (track : { t // t ∈ plan.tracks }) (cycleId : D.Uid) (interval : D.Cycle)
    (hfresh : cycleId ∉ plan.cycles.keys)
    (hdisjoint : ¬OverlapsOnTrack (plan := plan) track.val cycleId interval) : Plan D :=
  let placed : PlacedCycle D := ⟨track.val, interval⟩
  let cycles' := plan.cycles.insert cycleId placed
  let cycleOrder' := plan.cycleOrder ++ [cycleId]
  have mem_old_of_new {x : D.Uid} (hx : x ∈ cycles'.keys) (hne : x ≠ cycleId) :
    x ∈ plan.cycles.keys := Finmap.mem_keys_of_mem_insert_of_ne hx hne
  { backlog := plan.backlog
    tracks := plan.tracks
    tracks_nodup := plan.tracks_nodup
    cycles := cycles'
    cycleOrder := cycleOrder'
    cycleOrder_nodup :=
      plan.cycleOrder_nodup.append (List.nodup_singleton cycleId) <| by
        intro x hx hsing
        have heq : x = cycleId := List.mem_singleton.mp hsing
        exact hfresh (heq ▸ (plan.mem_cycleOrder_iff x).mp hx)
    mem_cycleOrder_iff := fun id => by
      change id ∈ plan.cycleOrder ++ [cycleId] ↔ id ∈ cycles'.keys
      rw [List.mem_append, List.mem_singleton, Finmap.mem_keys, Finmap.mem_insert]
      constructor
      · rintro (h | rfl)
        · exact Or.inr (Finmap.mem_keys.mp ((plan.mem_cycleOrder_iff id).mp h))
        · exact Or.inl rfl
      · rintro (rfl | h)
        · exact Or.inr rfl
        · exact Or.inl ((plan.mem_cycleOrder_iff id).mpr (Finmap.mem_keys.mpr h))
    cycles_on_tracks := fun c => by
      by_cases hc : ↑c = cycleId
      · obtain ⟨id, _⟩ := c
        change id = cycleId at hc
        subst hc
        rw [Finmap.get_insert_self]
        exact track.property
      · have hold : ↑c ∈ plan.cycles.keys := mem_old_of_new c.property hc
        have : cycles'.get c = plan.cycles.get ⟨↑c, hold⟩ := Finmap.get_insert_of_ne c hc
        rw [this]
        exact plan.cycles_on_tracks ⟨↑c, hold⟩
    no_overlaps := by
      intro c1 c2 hne htrack
      by_cases h1 : ↑c1 = cycleId <;> by_cases h2 : ↑c2 = cycleId
      · exact absurd (Subtype.ext (h1.trans h2.symm)) hne
      · obtain ⟨id1, _⟩ := c1
        change id1 = cycleId at h1
        subst h1
        have hold2 : ↑c2 ∈ plan.cycles.keys := mem_old_of_new c2.property h2
        rw [Finmap.get_insert_self, Finmap.get_insert_of_ne c2 h2] at htrack ⊢
        intro hov
        exact hdisjoint ⟨⟨↑c2, hold2⟩, h2, htrack.symm, hov⟩
      · obtain ⟨id2, _⟩ := c2
        change id2 = cycleId at h2
        subst h2
        have hold1 : ↑c1 ∈ plan.cycles.keys := mem_old_of_new c1.property h1
        rw [Finmap.get_insert_of_ne c1 h1, Finmap.get_insert_self] at htrack ⊢
        intro hov
        exact hdisjoint ⟨⟨↑c1, hold1⟩, h1, htrack, Cycle.overlaps_comm.mp hov⟩
      · have hold1 : ↑c1 ∈ plan.cycles.keys := mem_old_of_new c1.property h1
        have hold2 : ↑c2 ∈ plan.cycles.keys := mem_old_of_new c2.property h2
        rw [Finmap.get_insert_of_ne c1 h1, Finmap.get_insert_of_ne c2 h2] at htrack ⊢
        exact plan.no_overlaps (fun heq => hne (Subtype.ext (Subtype.mk.inj heq))) htrack
    scheduled? :=
      moveSchedules (plan := plan) cycles' fun c =>
        some
          ⟨↑c, Finmap.mem_keys.mpr (Finmap.mem_insert.mpr (Or.inr (Finmap.mem_keys.mp c.property)))⟩
    due? := plan.due? }

/-- Remove a cycle and clear schedules that pointed at it. -/
def removeCycle (target : plan.cycles.keys) : Plan D :=
  let cycles' := plan.cycles.erase target.val
  let cycleOrder' := plan.cycleOrder.filter (fun x : D.Uid => x ≠ target.val)
  have mem_old_of_new {x : D.Uid} (hx : x ∈ cycles'.keys) : x ∈ plan.cycles.keys :=
    (Finmap.mem_keys_of_mem_erase hx).2
  { backlog := plan.backlog
    tracks := plan.tracks
    tracks_nodup := plan.tracks_nodup
    cycles := cycles'
    cycleOrder := cycleOrder'
    cycleOrder_nodup := plan.cycleOrder_nodup.filter (fun x : D.Uid => x ≠ target.val)
    mem_cycleOrder_iff := fun id => by
      change id ∈ plan.cycleOrder.filter (fun x : D.Uid => x ≠ target.val) ↔ id ∈ cycles'.keys
      rw [List.mem_filter, Finmap.mem_keys, Finmap.mem_erase, decide_eq_true_iff]
      constructor
      · rintro ⟨hmem, hne⟩
        exact ⟨hne, Finmap.mem_keys.mp ((plan.mem_cycleOrder_iff id).mp hmem)⟩
      · rintro ⟨hne, hmem⟩
        exact ⟨(plan.mem_cycleOrder_iff id).mpr (Finmap.mem_keys.mpr hmem), hne⟩
    cycles_on_tracks := fun c => by
      have : cycles'.get c = plan.cycles.get ⟨↑c, mem_old_of_new c.property⟩ := Finmap.get_erase c
      rw [this]
      exact plan.cycles_on_tracks _
    no_overlaps := by
      intro c1 c2 hne htrack
      have e1 := Finmap.get_erase c1
      have e2 := Finmap.get_erase c2
      rw [e1, e2] at htrack ⊢
      exact plan.no_overlaps (fun heq => hne (Subtype.ext (Subtype.mk.inj heq))) htrack
    scheduled? :=
      moveSchedules (plan := plan) cycles' fun c =>
        if heq : ↑c = target.val then none
        else
          some
            ⟨↑c, by
              rw [Finmap.mem_keys, Finmap.mem_erase]
              exact ⟨heq, Finmap.mem_keys.mp c.property⟩⟩
    due? := plan.due? }

/--
Replace the placed cycle at `target` with `placed`, keeping schedules that name it.
Requires `placed.track` to be a known track and the new interval not to overlap others there.
-/
private def replaceCycle (target : plan.cycles.keys) (placed : PlacedCycle D)
    (htrack : placed.track ∈ plan.tracks)
    (hdisjoint : ¬OverlapsOnTrack (plan := plan) placed.track ↑target placed.cycle) : Plan D :=
  let cycles' := plan.cycles.replace target.val placed
  have mem_old_of_new {x : D.Uid} (hx : x ∈ cycles'.keys) : x ∈ plan.cycles.keys :=
    Finmap.mem_keys_of_mem_replace hx
  have mem_new_of_old {x : D.Uid} (hx : x ∈ plan.cycles.keys) : x ∈ cycles'.keys := by
    rwa [Finmap.keys_replace]
  { backlog := plan.backlog
    tracks := plan.tracks
    tracks_nodup := plan.tracks_nodup
    cycles := cycles'
    cycleOrder := plan.cycleOrder
    cycleOrder_nodup := plan.cycleOrder_nodup
    mem_cycleOrder_iff := fun id => by
      have hkeys : cycles'.keys = plan.cycles.keys :=
        Finmap.keys_replace (a := target.val) (b := placed) (s := plan.cycles)
      rw [plan.mem_cycleOrder_iff id, hkeys]
    cycles_on_tracks := fun c => by
      have hold := mem_old_of_new c.property
      by_cases hc : ↑c = target.val
      · obtain ⟨id, _⟩ := c
        change id = target.val at hc
        subst hc
        rw [Finmap.get_replace_self]
        exact htrack
      · have : cycles'.get c = plan.cycles.get ⟨↑c, hold⟩ := Finmap.get_replace_of_ne c hc
        rw [this]
        exact plan.cycles_on_tracks ⟨↑c, hold⟩
    no_overlaps := by
      intro c1 c2 hne htrack'
      by_cases h1 : ↑c1 = target.val <;> by_cases h2 : ↑c2 = target.val
      · exact absurd (Subtype.ext (h1.trans h2.symm)) hne
      · obtain ⟨id1, _⟩ := c1
        change id1 = target.val at h1
        subst h1
        have hold2 := mem_old_of_new c2.property
        rw [Finmap.get_replace_self, Finmap.get_replace_of_ne c2 h2] at htrack' ⊢
        intro hov
        exact hdisjoint ⟨⟨↑c2, hold2⟩, h2, htrack'.symm, hov⟩
      · obtain ⟨id2, _⟩ := c2
        change id2 = target.val at h2
        subst h2
        have hold1 := mem_old_of_new c1.property
        rw [Finmap.get_replace_of_ne c1 h1, Finmap.get_replace_self] at htrack' ⊢
        intro hov
        exact hdisjoint ⟨⟨↑c1, hold1⟩, h1, htrack', Cycle.overlaps_comm.mp hov⟩
      · have hold1 := mem_old_of_new c1.property
        have hold2 := mem_old_of_new c2.property
        rw [Finmap.get_replace_of_ne c1 h1, Finmap.get_replace_of_ne c2 h2] at htrack' ⊢
        exact plan.no_overlaps (fun heq => hne (Subtype.ext (Subtype.mk.inj heq))) htrack'
    scheduled? := moveSchedules (plan := plan) cycles' fun c => some ⟨↑c, mem_new_of_old c.property⟩
    due? := plan.due? }

/-- Replace the interval of an existing cycle; schedules that name it are kept. -/
def setCycleInterval (target : plan.cycles.keys) (interval : D.Cycle)
    (hdisjoint : ¬OverlapsOnTrack (plan := plan) (plan.cycles.get target).track ↑target interval) :
    Plan D :=
  plan.replaceCycle target ⟨(plan.cycles.get target).track, interval⟩ (plan.cycles_on_tracks target)
    hdisjoint

/--
Move a cycle onto another existing track; schedules that name it are kept.

Same-track moves leave the plan unchanged. Cross-track moves append on `cycleOrder`
(delete then push) so plan-wide insertion order stays recoverable from per-track snapshot
lists — same as the Haskell core.
-/
def moveCycle (target : plan.cycles.keys) (track : { t // t ∈ plan.tracks })
    (hdisjoint : ¬OverlapsOnTrack (plan := plan) track.val ↑target (plan.cycles.get target).cycle) :
    Plan D :=
  if (plan.cycles.get target).track = track.val then
    plan
  else
    let plan' :=
      plan.replaceCycle target ⟨track.val, (plan.cycles.get target).cycle⟩ track.property hdisjoint
    let cycleOrder' := plan.cycleOrder.filter (fun x : D.Uid => x ≠ target.val) ++ [target.val]
    { plan' with
      cycleOrder := cycleOrder'
      cycleOrder_nodup := by
        refine
          (plan.cycleOrder_nodup.filter (fun x : D.Uid => x ≠ target.val)).append
            (List.nodup_singleton (target.val : D.Uid)) ?_
        intro x hx hsing
        have heq : x = target.val := List.mem_singleton.mp hsing
        have hne : x ≠ target.val := of_decide_eq_true (List.mem_filter.mp hx).2
        exact hne heq
      mem_cycleOrder_iff := fun id => by
        have hkeys : plan'.cycles.keys = plan.cycles.keys := by
          simp only [plan']
          exact
            Finmap.keys_replace (a := target.val)
              (b := ⟨track.val, (plan.cycles.get target).cycle⟩) (s := plan.cycles)
        change
          id ∈ plan.cycleOrder.filter (fun x : D.Uid => x ≠ target.val) ++ [target.val] ↔
            id ∈ plan'.cycles.keys
        rw [hkeys, List.mem_append, List.mem_filter, List.mem_singleton, decide_eq_true_iff,
          plan.mem_cycleOrder_iff id]
        constructor
        · rintro (⟨hmem, _⟩ | rfl)
          · exact hmem
          · exact target.property
        · intro hmem
          by_cases heq : id = target.val
          · exact Or.inr heq
          · exact Or.inl ⟨hmem, heq⟩ }

/-- Schedule link: `goal` is placed into `cycle`. -/
structure ScheduleLink (plan : Plan D) where
  goal : plan.backlog.keys
  cycle : plan.cycles.keys

/-- Assign `goal` to a cycle (overwrites any previous schedule). -/
@[expose]
def setSchedule (link : plan.ScheduleLink) : Plan D where
  backlog := plan.backlog
  tracks := plan.tracks
  tracks_nodup := plan.tracks_nodup
  cycles := plan.cycles
  cycleOrder := plan.cycleOrder
  cycleOrder_nodup := plan.cycleOrder_nodup
  mem_cycleOrder_iff := plan.mem_cycleOrder_iff
  cycles_on_tracks := plan.cycles_on_tracks
  no_overlaps := plan.no_overlaps
  scheduled? := fun g => if g = link.goal then some link.cycle else plan.scheduled? g
  due? := plan.due?

/-- Clear `goal`'s schedule (idempotent). -/
@[expose]
def unsetSchedule (goal : plan.backlog.keys) : Plan D where
  backlog := plan.backlog
  tracks := plan.tracks
  tracks_nodup := plan.tracks_nodup
  cycles := plan.cycles
  cycleOrder := plan.cycleOrder
  cycleOrder_nodup := plan.cycleOrder_nodup
  mem_cycleOrder_iff := plan.mem_cycleOrder_iff
  cycles_on_tracks := plan.cycles_on_tracks
  no_overlaps := plan.no_overlaps
  scheduled? := fun g => if g = goal then none else plan.scheduled? g
  due? := plan.due?

/-- Set `goal`'s due instant (overwrites any previous due). -/
@[expose]
def setDue (goal : plan.backlog.keys) (due : D.Instant) : Plan D where
  backlog := plan.backlog
  tracks := plan.tracks
  tracks_nodup := plan.tracks_nodup
  cycles := plan.cycles
  cycleOrder := plan.cycleOrder
  cycleOrder_nodup := plan.cycleOrder_nodup
  mem_cycleOrder_iff := plan.mem_cycleOrder_iff
  cycles_on_tracks := plan.cycles_on_tracks
  no_overlaps := plan.no_overlaps
  scheduled? := plan.scheduled?
  due? := fun g => if g = goal then some due else plan.due? g

/-- Clear `goal`'s due (idempotent). -/
@[expose]
def unsetDue (goal : plan.backlog.keys) : Plan D where
  backlog := plan.backlog
  tracks := plan.tracks
  tracks_nodup := plan.tracks_nodup
  cycles := plan.cycles
  cycleOrder := plan.cycleOrder
  cycleOrder_nodup := plan.cycleOrder_nodup
  mem_cycleOrder_iff := plan.mem_cycleOrder_iff
  cycles_on_tracks := plan.cycles_on_tracks
  no_overlaps := plan.no_overlaps
  scheduled? := plan.scheduled?
  due? := fun g => if g = goal then none else plan.due? g

theorem setSchedule_scheduled?_self (link : plan.ScheduleLink) :
    (plan.setSchedule link).scheduled? link.goal = some link.cycle :=
  ite_eq_left rfl

theorem setSchedule_scheduled?_of_ne (link : plan.ScheduleLink) (g : plan.backlog.keys)
    (hne : g ≠ link.goal) : (plan.setSchedule link).scheduled? g = plan.scheduled? g :=
  ite_eq_right hne

theorem unsetSchedule_scheduled?_self (goal : plan.backlog.keys) :
    (plan.unsetSchedule goal).scheduled? goal = none :=
  ite_eq_left rfl

theorem unsetSchedule_scheduled?_of_ne (goal : plan.backlog.keys) (g : plan.backlog.keys)
    (hne : g ≠ goal) : (plan.unsetSchedule goal).scheduled? g = plan.scheduled? g :=
  ite_eq_right hne

theorem setDue_due?_self (goal : plan.backlog.keys) (due : D.Instant) :
    (plan.setDue goal due).due? goal = some due :=
  ite_eq_left rfl

theorem setDue_due?_of_ne (goal : plan.backlog.keys) (due : D.Instant) (g : plan.backlog.keys)
    (hne : g ≠ goal) : (plan.setDue goal due).due? g = plan.due? g :=
  ite_eq_right hne

theorem unsetDue_due?_self (goal : plan.backlog.keys) : (plan.unsetDue goal).due? goal = none :=
  ite_eq_left rfl

theorem unsetDue_due?_of_ne (goal : plan.backlog.keys) (g : plan.backlog.keys) (hne : g ≠ goal) :
    (plan.unsetDue goal).due? g = plan.due? g :=
  ite_eq_right hne

/-!
### Goal mutations

Each backlog operation lifts to the plan by `withBacklog`, which keeps every
goal's schedule and due by uid. Removing a goal drops those rows with it.
-/

/--
Replace the backlog, keeping each goal's schedule and due by uid.
Goals absent from the old backlog start unscheduled and without a due.
-/
@[expose]
def withBacklog (backlog' : Backlog D) : Plan D where
  backlog := backlog'
  tracks := plan.tracks
  tracks_nodup := plan.tracks_nodup
  cycles := plan.cycles
  cycleOrder := plan.cycleOrder
  cycleOrder_nodup := plan.cycleOrder_nodup
  mem_cycleOrder_iff := plan.mem_cycleOrder_iff
  cycles_on_tracks := plan.cycles_on_tracks
  no_overlaps := plan.no_overlaps
  scheduled? := fun g => if hold : ↑g ∈ plan.backlog.keys then plan.scheduled? ⟨↑g, hold⟩ else none
  due? := fun g => if hold : ↑g ∈ plan.backlog.keys then plan.due? ⟨↑g, hold⟩ else none

theorem withBacklog_scheduled?_of_mem (backlog' : Backlog D) (g : backlog'.keys)
    (hold : ↑g ∈ plan.backlog.keys) :
    (plan.withBacklog backlog').scheduled? g = plan.scheduled? ⟨↑g, hold⟩ :=
  dite_eq_left hold

theorem withBacklog_scheduled?_of_not_mem (backlog' : Backlog D) (g : backlog'.keys)
    (hnew : ↑g ∉ plan.backlog.keys) : (plan.withBacklog backlog').scheduled? g = none :=
  dite_eq_right hnew

theorem withBacklog_due?_of_mem (backlog' : Backlog D) (g : backlog'.keys)
    (hold : ↑g ∈ plan.backlog.keys) : (plan.withBacklog backlog').due? g = plan.due? ⟨↑g, hold⟩ :=
  dite_eq_left hold

theorem withBacklog_due?_of_not_mem (backlog' : Backlog D) (g : backlog'.keys)
    (hnew : ↑g ∉ plan.backlog.keys) : (plan.withBacklog backlog').due? g = none :=
  dite_eq_right hnew

/-- Add a fresh goal under a caller-supplied uid; it starts unscheduled and without a due. -/
@[expose]
def addGoal (uid : D.Uid) (goal : D.Goal) (hfresh : uid ∉ plan.backlog.keys) : Plan D :=
  plan.withBacklog (plan.backlog.addGoal uid goal hfresh)

theorem addGoal_scheduled?_new (uid : D.Uid) (goal : D.Goal) (hfresh : uid ∉ plan.backlog.keys)
    (hmem : uid ∈ (plan.backlog.addGoal uid goal hfresh).keys) :
    (plan.addGoal uid goal hfresh).scheduled? ⟨uid, hmem⟩ = none :=
  withBacklog_scheduled?_of_not_mem _ ⟨uid, hmem⟩ hfresh

theorem addGoal_due?_new (uid : D.Uid) (goal : D.Goal) (hfresh : uid ∉ plan.backlog.keys)
    (hmem : uid ∈ (plan.backlog.addGoal uid goal hfresh).keys) :
    (plan.addGoal uid goal hfresh).due? ⟨uid, hmem⟩ = none :=
  withBacklog_due?_of_not_mem _ ⟨uid, hmem⟩ hfresh

/-- Update an existing goal by applying `f`; its schedule and due are kept. -/
@[expose]
def updateGoal (target : plan.backlog.keys) (f : D.Goal → D.Goal) : Plan D :=
  plan.withBacklog (plan.backlog.updateGoal target f)

/-- Every goal keeps its schedule through `updateGoal`. -/
theorem updateGoal_scheduled? (target : plan.backlog.keys) (f : D.Goal → D.Goal)
    (g : (plan.backlog.updateGoal target f).keys) (hold : ↑g ∈ plan.backlog.keys) :
    (plan.updateGoal target f).scheduled? g = plan.scheduled? ⟨↑g, hold⟩ :=
  withBacklog_scheduled?_of_mem _ g hold

/-- Every goal keeps its due through `updateGoal`. -/
theorem updateGoal_due? (target : plan.backlog.keys) (f : D.Goal → D.Goal)
    (g : (plan.backlog.updateGoal target f).keys) (hold : ↑g ∈ plan.backlog.keys) :
    (plan.updateGoal target f).due? g = plan.due? ⟨↑g, hold⟩ :=
  withBacklog_due?_of_mem _ g hold

/-- Remove a goal together with its dependencies, parent links into it, schedule, and due. -/
@[expose]
def removeGoal (target : plan.backlog.keys) : Plan D :=
  plan.withBacklog (plan.backlog.removeGoal target)

/-- Every goal remaining after `removeGoal` keeps its schedule. -/
theorem removeGoal_scheduled? (target : plan.backlog.keys)
    (g : (plan.backlog.removeGoal target).keys) (hold : ↑g ∈ plan.backlog.keys) :
    (plan.removeGoal target).scheduled? g = plan.scheduled? ⟨↑g, hold⟩ :=
  withBacklog_scheduled?_of_mem _ g hold

/-- Every goal remaining after `removeGoal` keeps its due. -/
theorem removeGoal_due? (target : plan.backlog.keys) (g : (plan.backlog.removeGoal target).keys)
    (hold : ↑g ∈ plan.backlog.keys) : (plan.removeGoal target).due? g = plan.due? ⟨↑g, hold⟩ :=
  withBacklog_due?_of_mem _ g hold

/-- Add a dependency edge that closes no cycle; schedules and dues are kept. -/
@[expose]
def addDependency (e : plan.backlog.Dependency)
    (hacyclic : ¬Relation.ReflTransGen plan.backlog.dependency.Adj e.requisite e.dependent) :
    Plan D :=
  plan.withBacklog (plan.backlog.addDependency e hacyclic)

/--
Remove a dependency edge (and the parent link it carried, if any); schedules and dues are kept.
-/
@[expose]
def removeDependency (e : plan.backlog.Dependency) : Plan D :=
  plan.withBacklog (plan.backlog.removeDependency e)

/-- Set a child's parent (adding the dependency if needed); schedules and dues are kept. -/
@[expose]
def setParent (link : plan.backlog.ParentLink)
    (hacyclic : ¬Relation.ReflTransGen plan.backlog.dependency.Adj link.child link.parent) :
    Plan D :=
  plan.withBacklog (plan.backlog.setParent link hacyclic)

/-- Clear a child's parent link, keeping the dependency edge; schedules and dues are kept. -/
@[expose]
def unsetParent (child : plan.backlog.keys) : Plan D :=
  plan.withBacklog (plan.backlog.unsetParent child)

/-!
### Goal–cycle relations
-/

/-- The cycle `g` is scheduled into, if any. -/
@[expose]
def cycleOf? (g : plan.backlog.keys) : Option D.Cycle :=
  (plan.scheduled? g).map fun c => (plan.cycles.get c).cycle

/-- The track of the cycle `g` is scheduled into, if any. -/
@[expose]
def trackOf? (g : plan.backlog.keys) : Option D.Uid :=
  (plan.scheduled? g).map fun c => (plan.cycles.get c).track

/-- The goals scheduled into cycle `c`. -/
@[expose]
def goalsInCycle (c : plan.cycles.keys) : Finset plan.backlog.keys :=
  Finset.univ.filter fun g => plan.scheduled? g = some c

theorem mem_goalsInCycle (c : plan.cycles.keys) (g : plan.backlog.keys) :
    g ∈ plan.goalsInCycle c ↔ plan.scheduled? g = some c := by simp [goalsInCycle]

/-! ### `cycleAt?` -/

/-- At most one cycle on `trackId` can contain a given instant. -/
theorem mem_unique_on_track (trackId : D.Uid) (time : D.Instant) {c1 c2 : plan.cycles.keys}
    (h1 : (plan.cycles.get c1).track = trackId ∧ time ∈ (plan.cycles.get c1).cycle)
    (h2 : (plan.cycles.get c2).track = trackId ∧ time ∈ (plan.cycles.get c2).cycle) : c1 = c2 := by
  by_contra hne
  have htrack : (plan.cycles.get c1).track = (plan.cycles.get c2).track := by rw [h1.1, h2.1]
  exact plan.no_overlaps hne htrack (Cycle.overlaps_of_common_point h1.2 h2.2)

/-- The unique cycle on `trackId` whose interval contains `time`, if any. -/
@[expose]
def cycleAt? (trackId : D.Uid) (time : D.Instant) : Option plan.cycles.keys :=
  if hexists :
      ∃ c : plan.cycles.keys,
        (plan.cycles.get c).track = trackId ∧ time ∈ (plan.cycles.get c).cycle then
    some <|
      Fintype.choose
          (fun c : plan.cycles.keys =>
            (plan.cycles.get c).track = trackId ∧ time ∈ (plan.cycles.get c).cycle) <|
        let ⟨c, hc⟩ := hexists
        ⟨c, hc, fun _ hc' => mem_unique_on_track trackId time hc' hc⟩
  else none

private theorem mem_choose_cycleAt? (trackId : D.Uid) (time : D.Instant)
    (hunique :
      ∃! c : plan.cycles.keys,
        (plan.cycles.get c).track = trackId ∧ time ∈ (plan.cycles.get c).cycle) :
    (plan.cycles.get (Fintype.choose _ hunique)).track = trackId ∧
      time ∈ (plan.cycles.get (Fintype.choose _ hunique)).cycle :=
  Fintype.choose_spec _ hunique

/-- If a cycle on `trackId` contains `time`, it is exactly the key returned by `cycleAt?`. -/
theorem cycleAt?_eq_of_mem (trackId : D.Uid) (time : D.Instant) (c : plan.cycles.keys)
    (h : (plan.cycles.get c).track = trackId ∧ time ∈ (plan.cycles.get c).cycle) :
    plan.cycleAt? trackId time = some c := by
  rw [cycleAt?, dite_eq_left_of_eq_true (eq_true ⟨c, h⟩)]
  exact congrArg some (mem_unique_on_track trackId time (mem_choose_cycleAt? trackId time _) h)

/-- `cycleAt?` finds exactly the cycle on `trackId` that contains the instant. -/
theorem cycleAt?_iff_mem (trackId : D.Uid) (time : D.Instant) (c : plan.cycles.keys) :
    plan.cycleAt? trackId time = some c ↔
      (plan.cycles.get c).track = trackId ∧ time ∈ (plan.cycles.get c).cycle := by
  refine ⟨fun hat => ?_, cycleAt?_eq_of_mem trackId time c⟩
  unfold cycleAt? at hat
  split at hat
  · rw [← Option.some.inj hat]
    exact mem_choose_cycleAt? trackId time _
  · cases hat

end Plan

end
