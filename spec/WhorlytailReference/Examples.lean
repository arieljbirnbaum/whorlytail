import WhorlytailReference.Domain
import WhorlytailReference.Plan

/-!
# Evaluation checks

`Plan.cycleAt?` runs as written on the reference domain, through `Fintype.choose`.
The `#guard`s evaluate at build time. Non-overlap on a track makes the cycle containing an
instant unique.
-/

open Reference

def week₁ : Reference.domain.Cycle where
  startTime := 0
  endTime := 7
  well_formed := by decide

/-- One track `⟨0⟩` with one week cycle `⟨1⟩` on interval `[0, 7)`. -/
def weeksPlan : _root_.Plan Reference.domain where
  backlog := emptyBacklog
  tracks := [⟨0⟩]
  tracks_nodup := by decide
  cycles := Finmap.singleton ⟨1⟩ ⟨⟨0⟩, week₁⟩
  cycleOrder := [⟨1⟩]
  cycleOrder_nodup := by decide
  mem_cycleOrder_iff := fun id => by
    constructor
    · intro h
      have : id = (⟨1⟩ : Reference.domain.Uid) := List.mem_singleton.mp h
      subst this
      simp
    · intro h
      have : id = (⟨1⟩ : Reference.domain.Uid) := (Finmap.mem_singleton _ _ _).mp h
      subst this
      simp
  cycles_on_tracks := fun c => by
    obtain ⟨id, hid⟩ := c
    have : id = (⟨1⟩ : Reference.domain.Uid) := (Finmap.mem_singleton _ _ _).mp hid
    subst this
    simp [Finmap.get, Finmap.lookup_singleton_eq]
  no_overlaps := fun {c1} => by
    obtain ⟨id1, hid1⟩ := c1
    have : id1 = (⟨1⟩ : Reference.domain.Uid) := (Finmap.mem_singleton _ _ _).mp hid1
    subst this
    intro c2 hne _
    obtain ⟨id2, hid2⟩ := c2
    have : id2 = (⟨1⟩ : Reference.domain.Uid) := (Finmap.mem_singleton _ _ _).mp hid2
    subst this
    exact absurd rfl hne
  scheduled? := fun _ => none
  due? := fun _ => none

#guard (weeksPlan.cycleAt? ⟨0⟩ 3).map (·.val.val) == some 1

#guard (weeksPlan.cycleAt? ⟨0⟩ 7).map (·.val.val) == none

#guard (weeksPlan.cycleAt? ⟨1⟩ 3).map (·.val.val) == none
