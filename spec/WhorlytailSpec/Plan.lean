import Mathlib.Combinatorics.Digraph.Basic
import WhorlytailSpec.Goal
import WhorlytailSpec.Id

/-!
# Plans

Goal universe with data/state components, blocking digraph, and bundled invariants.
-/

structure PlanState (ι : Type) [DecidableEq ι] where
  goals : Finset (Uid Goal ι)
  data : goals → Goal.Payload
  state : goals → Goal.Status
  «blocks» : Digraph goals
  hWellFounded : WellFounded «blocks».Adj
  parent? : (g : goals) → Option { b : goals // «blocks».Adj g b }
  hNoPendingChildren :
    ∀ c p, parent? c = some p → (state p.val).isFinished → (state c).isFinished

def PlanState.unfinished {ι : Type} [DecidableEq ι] {plan : PlanState ι} (g : plan.goals) : Prop :=
  (plan.state g).isUnfinished

def PlanState.blocked {ι : Type} [DecidableEq ι] {plan : PlanState ι} (g : plan.goals) : Prop :=
  ∃ b : plan.goals, Relation.TransGen plan.«blocks».Adj b g ∧ unfinished b

def PlanState.ready {ι : Type} [DecidableEq ι] {plan : PlanState ι} (g : plan.goals) : Prop :=
  unfinished g ∧ ¬blocked g

def PlanState.nextGoals {ι : Type} [DecidableEq ι] (plan : PlanState ι) :=
  { goal : plan.goals // ready goal }
