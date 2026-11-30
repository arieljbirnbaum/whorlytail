module

public import Mathlib.Algebra.Order.AddTorsor
public import Mathlib.Algebra.Torsor.Defs
public import Mathlib.Order.WithBot

/-!
# Time and intervals

Durations are an ordered additive group. Times are a torsor over that group:
a free transitive action, and no zero on the time type. `LinearOrder` supplies
the comparison, including a `compare` that agrees with `<`.

Missing times are `WithTop` (`⊤`). Subtracting two extended times is partial:
`⊤ - ⊤ = none`.
-/

-- FIXME(duration-comm): commutative durations, so the diagram law
-- `(t + d₁) + d₂ = t + (d₁ + d₂)` holds for mathlib's left torsor action.
public class Durationlike (δ : Type) extends AddCommGroup δ, LinearOrder δ, IsOrderedAddMonoid δ

public class Timelike (τ : Type) extends LinearOrder τ where
  Duration : Type
  [durationLike : Durationlike Duration]
  [torsor : AddTorsor Duration τ]
  -- FIXME(ordered-action): translation is monotone and reflecting, so duration
  -- order and time order cannot disagree.
  [orderedAction : IsOrderedCancelVAdd Duration τ]

public abbrev Duration {τ : Type} [inst : Timelike τ] :=
  inst.Duration

namespace Timelike

public instance instDurationlike {τ : Type} [inst : Timelike τ] : Durationlike inst.Duration :=
  inst.durationLike

public instance instAddTorsor {τ : Type} [inst : Timelike τ] : AddTorsor inst.Duration τ :=
  inst.torsor

public instance instOrderedAction {τ : Type} [inst : Timelike τ] :
    IsOrderedCancelVAdd inst.Duration τ :=
  inst.orderedAction

variable {τ : Type} [inst : Timelike τ]

/-- `{−∞} ∪ Duration ∪ {∞}`. -/
public abbrev ExtendedDuration :=
  WithBot (WithTop inst.Duration)

public def embedDuration (d : inst.Duration) : ExtendedDuration (τ := τ) :=
  ↑(d : WithTop inst.Duration)

public def addTime (t : τ) (d : inst.Duration) : τ :=
  d +ᵥ t

public def subTime (t₁ t₂ : τ) : inst.Duration :=
  t₁ -ᵥ t₂

public def subDuration (t : τ) (d : inst.Duration) : τ :=
  addTime t (-d)

public theorem addTime_assoc (t : τ) (d₁ d₂ : inst.Duration) :
    addTime (addTime t d₁) d₂ = addTime t (d₁ + d₂) := by
  simp only [addTime]
  rw [← add_vadd, add_comm d₂ d₁]

public theorem addTime_zero (t : τ) : addTime t 0 = t :=
  AddAction.zero_vadd t

public theorem subTime_addTime (t : τ) (d : inst.Duration) : subTime (addTime t d) t = d := by
  simp [addTime, subTime]

public theorem addTime_subTime (t₁ t₂ : τ) : addTime t₂ (subTime t₁ t₂) = t₁ := by
  simp [addTime, subTime]

public theorem subTime_self (t : τ) : subTime t t = 0 := by simp [subTime]

public theorem subDuration_addTime (t : τ) (d : inst.Duration) :
    subDuration (addTime t d) d = t := by simp [subDuration, addTime, ← add_vadd, neg_add_cancel]

public theorem addTime_subDuration (t : τ) (d : inst.Duration) :
    addTime (subDuration t d) d = t := by simp [subDuration, addTime, ← add_vadd, add_neg_cancel]

public theorem subTime_addTime_cancel (t : τ) (d₁ d₂ : inst.Duration) :
    subTime (addTime t d₁) (addTime t d₂) = d₁ - d₂ := by
  simp [addTime, subTime, vadd_vsub_vadd_cancel_right]

-- FIXME(infinity-duration): a finite duration does not move `⊤`. The diagram
-- extends the action to `Time + {∞}` and does not write this case.
public def addTimeExt (t : WithTop τ) (d : inst.Duration) : WithTop τ :=
  WithTop.recTopCoe ⊤ (fun finite => ↑(addTime finite d)) t

public def subDurationExt (t : WithTop τ) (d : inst.Duration) : WithTop τ :=
  addTimeExt t (-d)

-- FIXME(vsub-mixed): `⊤ - ↑t = some ⊤` and `↑t - ⊤ = some ⊥`. The diagram gives
-- the result set `{-∞} ∪ ±Duration ∪ {∞}` and `⊤ - ⊤ = none`, not this split.
public def subTimeExt (t₁ t₂ : WithTop τ) : Option (ExtendedDuration (τ := τ)) :=
  let topCase : Option (ExtendedDuration (τ := τ)) :=
    WithTop.recTopCoe none (fun _ => some (⊤ : ExtendedDuration (τ := τ))) t₂
  let finiteCase (finite₁ : τ) : Option (ExtendedDuration (τ := τ)) :=
    WithTop.recTopCoe (some ⊥) (fun finite₂ => some (embedDuration (subTime finite₁ finite₂))) t₂
  WithTop.recTopCoe topCase finiteCase t₁

public def clearanceSub (dependent own : WithTop τ) : ExtendedDuration (τ := τ) :=
  let topCase : ExtendedDuration (τ := τ) := WithTop.recTopCoe ⊤ (fun _ => ⊤) own
  let finiteCase (finiteDependent : τ) : ExtendedDuration (τ := τ) :=
    WithTop.recTopCoe ⊥ (fun finiteOwn => embedDuration (subTime finiteDependent finiteOwn)) own
  WithTop.recTopCoe topCase finiteCase dependent

public theorem subTimeExt_top_top : subTimeExt (⊤ : WithTop τ) ⊤ = none := by simp [subTimeExt]

public theorem clearanceSub_top_top : clearanceSub (⊤ : WithTop τ) ⊤ = ⊤ := by simp [clearanceSub]

public theorem subTimeExt_coe (t₁ t₂ : τ) :
    subTimeExt (↑t₁) (↑t₂) = some (embedDuration (subTime t₁ t₂)) := by
  simp [subTimeExt, embedDuration]

public theorem addTimeExt_coe (t : τ) (d : inst.Duration) : addTimeExt (↑t) d = ↑(addTime t d) := by
  simp [addTimeExt]

public theorem subDurationExt_coe (t : τ) (d : inst.Duration) :
    subDurationExt (↑t) d = ↑(subDuration t d) := by simp [subDurationExt, addTimeExt, subDuration]

end Timelike

public structure Interval (τ : Type) [Timelike τ] where
  start : τ
  stop : τ -- `end` is reserved in Lean
  valid : start < stop

public def Interval.contains {τ : Type} [Timelike τ] (outer inner : Interval τ) : Prop :=
  outer.start ≤ inner.start ∧ inner.stop ≤ outer.stop

public def Interval.containsPoint {τ : Type} [Timelike τ] (interval : Interval τ) (point : τ) :
    Prop :=
  interval.start ≤ point ∧ point < interval.stop

public theorem Interval.contains_trans {τ : Type} [Timelike τ] {outer middle inner : Interval τ}
    (hom : outer.contains middle) (hmi : middle.contains inner) : outer.contains inner := by
  unfold Interval.contains at *
  exact ⟨le_trans hom.1 hmi.1, le_trans hmi.2 hom.2⟩
