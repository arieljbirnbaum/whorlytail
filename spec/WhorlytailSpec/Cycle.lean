import Mathlib.Data.Finset.Basic
import WhorlytailSpec.Id
import WhorlytailSpec.Time

/-!
# Cycles

A cycle store: live ids plus interval / parent components (no embedded ids).
-/

/-- Phantom tag for cycle identities. -/
inductive Cycle where

structure CycleStore (τ : Type) (ι : Type) [Timelike τ] [DecidableEq ι] where
  cycles : Finset (Uid Cycle ι)
  interval : cycles → Interval τ
  parent? : (c : cycles) → Option cycles

def CycleStore.within {τ ι : Type} [Timelike τ] [DecidableEq ι] (store : CycleStore τ ι)
    (inner outer : store.cycles) : Prop :=
  (store.interval outer).contains (store.interval inner)

theorem CycleStore.within_trans {τ ι : Type} [Timelike τ] [DecidableEq ι] (store : CycleStore τ ι)
    (inner middle outer : store.cycles) (him : store.within inner middle)
    (hmo : store.within middle outer) : store.within inner outer := by
  exact Interval.contains_trans hmo him
