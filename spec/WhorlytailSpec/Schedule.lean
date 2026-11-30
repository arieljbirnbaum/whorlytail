module

public import Mathlib.Data.Finset.Lattice.Fold
public import Mathlib.Order.WithBot
public import WhorlytailSpec.Goal

/-!
# Derived schedule

Backward pass on a goal store: `startStar`, `dueFromDownstream` (`dueᵈ`),
`dueStar`, `clearance`, and the predicates `isLate`, `overdue`, and
`shouldHaveStarted`. `now` is an argument of the predicates that use it.
-/

namespace Goal

public class ScheduleTimes (Duration : Type) (τ : Type) [Timelike τ] where
  -- FIXME(step-back): calendar step back by an estimate. No translation laws.
  stepBack : τ → Duration → τ
  Gap : Type
  -- FIXME(clearance-diff): gap between two finite times. Not an estimate and not a group.
  finiteGap : τ → τ → Gap

public abbrev ClearanceValue (Duration : Type) (τ : Type) [Timelike τ] [ScheduleTimes Duration τ] :=
  WithBot (WithTop (ScheduleTimes.Gap Duration τ))

public section

variable {ι : Type} [DecidableEq ι] {Duration τ : Type} [Timelike τ] [ScheduleTimes Duration τ]
  {store : Store (ι := ι) (τ := τ) (Duration := Duration)}

-- FIXME(infinity-duration): a missing time stays missing when stepped back by an estimate.
public def stepBackExt (t : WithTop τ) (estimate : Duration) : WithTop τ :=
  WithTop.recTopCoe (⊤ : WithTop τ)
    (fun finite => (ScheduleTimes.stepBack (τ := τ) finite estimate : WithTop τ)) t

-- FIXME(vsub-mixed): `⊤` minus a finite time is `⊤`, and a finite time minus `⊤` is `⊥`.
-- Clearance alone maps `⊤ − ⊤` to `⊤`.
public def clearanceDiff (dependent own : WithTop τ) : ClearanceValue Duration τ :=
  let topCase : ClearanceValue Duration τ := WithTop.recTopCoe ⊤ (fun _ => ⊤) own
  let finiteCase (finiteDependent : τ) : ClearanceValue Duration τ :=
    WithTop.recTopCoe ⊥
      (fun finiteOwn =>
        WithBot.some (WithTop.some (ScheduleTimes.finiteGap (τ := τ) finiteDependent finiteOwn)))
      own
  WithTop.recTopCoe topCase finiteCase dependent

-- FIXME(empty-min): a missing `startStar`, and any goal `g` does not block, contributes `⊤`.
-- `⊤` is the identity of `min`, so the empty downstream set is `⊤`.
open Classical in
public noncomputable def dueFromDownstream (g : store.goals) : WithTop τ :=
  downstreamWellFounded.fix
    (fun g downstream =>
      store.goals.attach.inf fun d =>
        if h : g blocks d then
          ((store.estimate d).map fun estimate =>
                stepBackExt (min (store.due d) (downstream d h)) estimate).getD
            ⊤
        else
          ⊤)
    g

public noncomputable def dueStar (g : store.goals) : WithTop τ :=
  min (store.due g) (dueFromDownstream g)

public noncomputable def startStar (g : store.goals) : Option (WithTop τ) :=
  (store.estimate g).map fun estimate => stepBackExt (dueStar g) estimate

public theorem dueStar_eq (g : store.goals) :
    dueStar g = min (store.due g) (dueFromDownstream g) := by
  simp [dueStar]

public theorem startStar_eq (g : store.goals) :
    startStar g = (store.estimate g).map fun estimate => stepBackExt (dueStar g) estimate := by
  simp [startStar]

open Classical in
public theorem dueFromDownstream_eq (g : store.goals) :
    dueFromDownstream g =
      store.goals.attach.inf fun d =>
        if _ : g blocks d then (startStar d).getD ⊤ else ⊤ := by
  unfold dueFromDownstream
  rw [WellFounded.fix_eq]
  rfl

public noncomputable def clearance (g : store.goals) : ClearanceValue Duration τ :=
  clearanceDiff (dueFromDownstream g) (store.due g)

public noncomputable def isLate (g : store.goals) : Prop :=
  dueFromDownstream g < store.due g

public noncomputable def overdue (g : store.goals) (now : τ) : Prop :=
  ¬isFinished g ∧ dueStar g < (now : WithTop τ)

public noncomputable def shouldHaveStarted (g : store.goals) (now : τ) : Prop :=
  needsAction g ∧
    match startStar g with
    | some start => start < (now : WithTop τ)
    | none => False

end

end Goal
