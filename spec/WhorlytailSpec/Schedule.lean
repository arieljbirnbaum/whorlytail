module

public import Mathlib.Data.Finset.Lattice.Fold
public import WhorlytailSpec.Goal

/-!
# Derived schedule

Backward pass on a goal store: `startStar`, `dueFromDownstream` (`dueᵈ`),
`dueStar`, `clearance`, and the predicates `isLate`, `overdue`, and
`shouldHaveStarted`. `now` is an argument of the predicates that use it.
-/

open Timelike

namespace Goal

public section

variable {ι : Type} [DecidableEq ι] {τ : Type} [inst : Timelike τ] {store : Store (ι := ι) (τ := τ)}

-- FIXME(empty-min): a missing `startStar`, and any goal `g` does not block, contributes `⊤`.
-- `⊤` is the identity of `min`, so the empty downstream set is `⊤`.
open Classical in
public noncomputable def dueFromDownstream (g : store.goals) : WithTop τ :=
  downstreamWellFounded.fix
    (fun g downstream =>
      store.goals.attach.inf fun d =>
        if h : g blocks d then
          ((store.estimate d).map fun estimate =>
                subDurationExt (min (store.due d) (downstream d h)) estimate).getD
            ⊤
        else
          ⊤)
    g

public noncomputable def dueStar (g : store.goals) : WithTop τ :=
  min (store.due g) (dueFromDownstream g)

public noncomputable def startStar (g : store.goals) : Option (WithTop τ) :=
  (store.estimate g).map fun estimate => subDurationExt (dueStar g) estimate

public theorem dueStar_eq (g : store.goals) :
    dueStar g = min (store.due g) (dueFromDownstream g) := by
  simp [dueStar]

public theorem startStar_eq (g : store.goals) :
    startStar g = (store.estimate g).map fun estimate => subDurationExt (dueStar g) estimate := by
  simp [startStar]

open Classical in
public theorem dueFromDownstream_eq (g : store.goals) :
    dueFromDownstream g =
      store.goals.attach.inf fun d =>
        if _ : g blocks d then (startStar d).getD ⊤ else ⊤ := by
  unfold dueFromDownstream
  rw [WellFounded.fix_eq]
  rfl

public noncomputable def clearance (g : store.goals) : ExtendedDuration (τ := τ) :=
  clearanceSub (dueFromDownstream g) (store.due g)

public noncomputable def isLate (g : store.goals) : Prop :=
  clearance g < embedDuration 0

public noncomputable def overdue (g : store.goals) (now : τ) : Prop :=
  ¬isFinished g ∧ dueStar g < (now : WithTop τ)

public noncomputable def shouldHaveStarted (g : store.goals) (now : τ) : Prop :=
  needsAction g ∧
    match startStar g with
    | some start => start < (now : WithTop τ)
    | none => False

end

end Goal
