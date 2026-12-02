import WhorlytailReference.Backlog
import WhorlytailReference.Domain
import WhorlytailSpec.Goal.Schedule
import WhorlytailSpec.Track

/-!
# Evaluation checks

The spec definitions the Haskell core has no counterpart for yet still run as written on the
reference domain: `Cycle.status`, `Track.cycleAt?` (through `Fintype.choose`) and the derived
schedule (through `WellFounded.fix`). Each `#guard` evaluates at build time.
-/

open Reference

def week₁ : Reference.domain.Cycle where
  payload := { title := "week 1", description := "" }
  startTime := 0
  endTime := 7
  well_formed := by decide

def weeks : Track Reference.domain :=
  let empty : Track Reference.domain :=
    { payload := { title := "weeks", description := "" }
      scale := 0
      cycles := ∅
      no_overlaps := fun {k₁} => absurd k₁.property (by simp) }
  empty.addCycle ⟨1⟩ week₁ (by decide) fun k => absurd k.property (by simp [empty])

#guard week₁.status (-1) == .future
#guard week₁.status 0 == .ongoing
#guard week₁.status 7 == .past
#guard (weeks.cycleAt? 3).map (·.val.val) == some 1
#guard (weeks.cycleAt? 7).map (·.val.val) == none

/-- `report` (due 10, estimate 3) must finish before `review` (due 20, estimate 12) starts. -/
def reviewed : Backlog Reference.domain :=
  let withReport :=
    (emptyBacklog (D := Reference.domain)).addGoal ⟨1⟩
      { payload := { title := "report", description := "" }
        status := .needsAction
        due := some 10
        estimate := some 3 }
      (by decide)
  let withReview :=
    withReport.addGoal ⟨2⟩
      { payload := { title := "review", description := "" }
        status := .needsAction
        due := some 20
        estimate := some 12 }
      (by decide)
  match run withReview (.addDependencyEdge ⟨1⟩ ⟨2⟩) with
  | .ok backlog => backlog
  | .error _ => withReview

#guard (sortedKeys reviewed).map (fun g => (Goal.finishBy g : WithTop ℤ)) == [some 8, some 20]
#guard (sortedKeys reviewed).map (fun g => (Goal.startBy g : WithTop ℤ)) == [some 5, some 8]
