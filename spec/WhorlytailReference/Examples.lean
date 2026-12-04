import WhorlytailReference.Domain
import WhorlytailSpec.Track

/-!
# Evaluation checks

`Track.cycleAt?` runs as written on the reference domain, through `Fintype.choose`.
The `#guard`s evaluate at build time. Non-overlap makes the cycle containing an instant unique.
-/

def week₁ : Reference.domain.Cycle where
  startTime := 0
  endTime := 7
  well_formed := by decide

def weeks : Track Reference.domain :=
  let empty : Track Reference.domain :=
    { cycles := ∅
      no_overlaps := fun {k₁} => absurd k₁.property (by simp) }
  empty.addCycle ⟨1⟩ week₁ (by decide) fun k => absurd k.property (by simp [empty])

#guard (weeks.cycleAt? 3).map (·.val.val) == some 1
#guard (weeks.cycleAt? 7).map (·.val.val) == none
