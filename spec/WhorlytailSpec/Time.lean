import Mathlib.Order.Basic

/-!
# Time and intervals
-/

class abbrev Time (τ : Type) := Preorder τ, Ord τ

structure Interval (τ : Type) [Time τ] where
  start : τ
  stop : τ -- `end` is reserved in Lean
  valid : start < stop

def Interval.contains {τ : Type} [Time τ] (outer inner : Interval τ) : Prop :=
  outer.start ≤ inner.start ∧ inner.stop ≤ outer.stop

def Interval.containsPoint {τ : Type} [Time τ] (interval : Interval τ) (point : τ) : Prop :=
  interval.start ≤ point ∧ point < interval.stop

theorem Interval.contains_trans {τ : Type} [Time τ] {outer middle inner : Interval τ}
    (hom : outer.contains middle) (hmi : middle.contains inner) : outer.contains inner := by
  unfold Interval.contains at *
  exact ⟨le_trans hom.1 hmi.1, le_trans hmi.2 hom.2⟩
