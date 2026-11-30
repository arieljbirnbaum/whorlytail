module

public import Mathlib.Combinatorics.Digraph.Basic
public import Mathlib.Data.Fintype.EquivFin
public import Mathlib.Data.Fintype.Sets
public import Mathlib.Order.WellFounded
public import WhorlytailSpec.Id
public import WhorlytailSpec.Time
public import WhorlytailSpec.WellFounded

/-!
# Goals

Tag, payload, and lifecycle state for plan goals.
-/

/-- Phantom tag for goal identities. -/
public inductive Goal where

namespace Goal

public structure Payload where
  title : String
  description : String

public inductive Status where
  | needsAction
  | inProgress
  | completed
  | cancelled

public def Status.isFinished (status : Status) : Prop :=
  match status with
  | .needsAction | .inProgress => False
  | .completed | .cancelled => True

public def Status.isUnfinished (status : Status) : Prop :=
  ¬status.isFinished

public section

variable {ι : Type} [DecidableEq ι] {τ : Type} [Timelike τ]

public structure Store {ι : Type} [DecidableEq ι] {τ : Type} [Timelike τ] where
  goals : Finset (Uid Goal ι)
  payload : goals → Payload
  status : goals → Status
  due : goals → WithTop τ
  estimate : goals → Option (Duration (τ := τ))
  dependency : Digraph goals
  hWellFoundedDependencies : WellFounded (flip dependency.Adj)
  parent? : (g : goals) → Option { b : goals // dependency.Adj b g }

variable {store : Store (ι := ι) (τ := τ)}

public def Requires :=
  store.dependency.Adj

infix:50 " requires " => Requires

public def parent? :=
  store.parent?

public def Comprises (parent child : store.goals) : Prop :=
  ∃ h, parent? child = some ⟨parent, h⟩

infix:50 " comprises " => Comprises

public def isFinished (g : store.goals) : Prop :=
  (store.status g).isFinished

public def isUnfinished (g : store.goals) : Prop :=
  (store.status g).isUnfinished

public def needsAction (g : store.goals) : Prop :=
  store.status g = .needsAction

public def ImmediatelyBlocks (blocker blocked : store.goals) : Prop :=
  isUnfinished blocker ∧ blocked requires blocker

infix:50 " immediatelyBlocks " => ImmediatelyBlocks

public def Blocks :=
  Relation.TransGen (ImmediatelyBlocks (store := store))

infix:50 " blocks " => Blocks

public theorem blocksWellFounded : WellFounded (Blocks (store := store)) :=
  WellFounded.transGen <| WellFounded.mono store.hWellFoundedDependencies fun _ _ h => h.2

public theorem not_blocks_self (g : store.goals) : ¬g blocks g :=
  (blocksWellFounded.irrefl).irrefl g

public theorem blocks_trans {a b c : store.goals} (hab : a blocks b) (hbc : b blocks c) :
    a blocks c := by
  unfold Blocks at *
  exact Relation.TransGen.trans hab hbc

public theorem downstreamWellFounded : WellFounded fun (d g : store.goals) => g blocks d :=
  Finite.wellFounded_flip_iff.mpr blocksWellFounded

public def IsChildOf (child parent : store.goals) : Prop :=
  ∃ h, parent? child = some ⟨parent, h⟩

infix:50 " isChildOf " => IsChildOf

public def IsDescendantOf :=
  Relation.TransGen (IsChildOf (store := store))

infix:50 " isDescendantOf " => IsDescendantOf

public def children (parent : store.goals) :=
  { child : store.goals // child isChildOf parent }

public def descendants (ancestor : store.goals) :=
  { descendant : store.goals // descendant isDescendantOf ancestor }

public def unfinishedDescendants (g : store.goals) :=
  { c : store.goals // c isDescendantOf g ∧ isUnfinished c }

public def isBlocked (g : store.goals) : Prop :=
  ∃ b : store.goals, b blocks g

public def isReady (g : store.goals) : Prop :=
  isUnfinished g ∧ ¬isBlocked g

namespace Store

public def nextGoals :=
  { goal : store.goals // isReady goal }

end Store

end

end Goal
