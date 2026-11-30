module

public import Mathlib.Order.Defs.LinearOrder

/-!
# Time and intervals

`Timelike` is a `LinearOrder`: `compare` agrees with `<`.
-/

public class abbrev Timelike (τ : Type) :=
  LinearOrder τ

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
