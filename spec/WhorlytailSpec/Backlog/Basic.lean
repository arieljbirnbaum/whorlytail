module

public import Mathlib.Combinatorics.Digraph.Basic
public import Mathlib.Data.Fintype.Sets
public import WhorlytailSpec.DecidableTransGen
public import WhorlytailSpec.Finmap
public import WhorlytailSpec.Goal.Basic
public import WhorlytailSpec.Id
public import WhorlytailSpec.Time
public import WhorlytailSpec.WellFounded
/-!
# Backlog

The backlog is the hierarchical collection of goals; it can hold several root hierarchies.
Finmap-backed goals with a well-founded dependency digraph, parent links, and the derived
relations: requirement, blocking, readiness, and the parent hierarchy.
-/

public section

variable {ι : Type} [DecidableEq ι] {τ δ : Type} [Instant τ] [Duration δ] [Time τ δ]

/-- The hierarchical collection of goals, possibly with several root hierarchies. -/
public structure Backlog {ι : Type} [DecidableEq ι] {τ δ : Type} [Instant τ] [Duration δ]
    [Time τ δ] where
  goals : Finmap fun _ : Uid ι => Goal τ δ
  dependency : Digraph goals.keys
  /-- Decidable edges, carried by every mutation, so derived relations stay computable. -/
  [decidableDependency : DecidableRel dependency.Adj]
  deps_well_founded : WellFounded (flip dependency.Adj)
  parent? : (g : goals.keys) → Option { b : goals.keys // dependency.Adj b g }

attribute [instance] Backlog.decidableDependency

/-- The uids of the goals in the backlog. -/
public abbrev Backlog.keys (backlog : Backlog (ι := ι) (τ := τ) (δ := δ)) : Finset (Uid ι) :=
  backlog.goals.keys

variable {backlog : Backlog (ι := ι) (τ := τ) (δ := δ)}

/-- `g`'s parent, forgetting the dependency edge that the parent link carries. -/
@[expose]
public def Backlog.parentKey? (g : backlog.keys) : Option backlog.keys :=
  (backlog.parent? g).map Subtype.val

namespace Goal

@[expose]
public def Requires :=
  backlog.dependency.Adj

scoped infix:50 " requires " => Requires

@[expose]
public def IsFinished (g : backlog.keys) : Prop :=
  (backlog.goals.get g).status.IsFinished

@[expose]
public def IsUnfinished (g : backlog.keys) : Prop :=
  (backlog.goals.get g).status.IsUnfinished

@[expose]
public def NeedsAction (g : backlog.keys) : Prop :=
  (backlog.goals.get g).status = .needsAction

@[expose]
public def ImmediatelyBlocks (blocker blocked : backlog.keys) : Prop :=
  IsUnfinished blocker ∧ blocked requires blocker

scoped infix:50 " immediatelyBlocks " => ImmediatelyBlocks

@[expose]
public def Blocks :=
  Relation.TransGen (ImmediatelyBlocks (backlog := backlog))

scoped infix:50 " blocks " => Blocks

public instance decidableIsFinished (g : backlog.keys) : Decidable (IsFinished g) := by
  unfold IsFinished
  infer_instance

public instance decidableIsUnfinished (g : backlog.keys) : Decidable (IsUnfinished g) := by
  unfold IsUnfinished Status.IsUnfinished
  infer_instance

public instance decidableNeedsAction (g : backlog.keys) : Decidable (NeedsAction g) := by
  unfold NeedsAction
  infer_instance

public instance decidableRequires (a b : backlog.keys) : Decidable (a requires b) := by
  unfold Requires
  infer_instance

public instance decidableImmediatelyBlocks (blocker blocked : backlog.keys) :
    Decidable (ImmediatelyBlocks blocker blocked) := by
  unfold ImmediatelyBlocks
  infer_instance

/-- Instantiates the general finite `TransGen` decidability theorem. -/
public instance decidableBlocks (g d : backlog.keys) : Decidable (g blocks d) := by
  unfold Blocks
  infer_instance

public theorem blocksWellFounded : WellFounded (Blocks (backlog := backlog)) :=
  WellFounded.transGen <| WellFounded.mono backlog.deps_well_founded fun _ _ h => h.2

public theorem not_blocks_self (g : backlog.keys) : ¬g blocks g :=
  (blocksWellFounded.irrefl).irrefl g

public theorem blocks_trans {a b c : backlog.keys} (hab : a blocks b) (hbc : b blocks c) :
    a blocks c := by
  unfold Blocks at *
  exact Relation.TransGen.trans hab hbc

public theorem downstreamWellFounded : WellFounded fun (d g : backlog.keys) => g blocks d :=
  Finite.wellFounded_flip_iff.mpr blocksWellFounded

/--
`child isChildOf parent`: `child`'s parent link points at `parent`.
Kept deliberately as the flipped-argument reading of `Comprises`, for readability.
-/
@[expose]
public def IsChildOf (child parent : backlog.keys) : Prop :=
  backlog.parentKey? child = some parent

scoped infix:50 " isChildOf " => IsChildOf

/--
`parent comprises child`: `child`'s parent link points at `parent`.
Kept deliberately as the flipped-argument reading of `IsChildOf`, for readability.
-/
@[expose]
public def Comprises (parent child : backlog.keys) : Prop :=
  child isChildOf parent

scoped infix:50 " comprises " => Comprises

public def IsDescendantOf :=
  Relation.TransGen (IsChildOf (backlog := backlog))

scoped infix:50 " isDescendantOf " => IsDescendantOf

public def IsBlocked (g : backlog.keys) : Prop :=
  ∃ b : backlog.keys, b blocks g

public def IsReady (g : backlog.keys) : Prop :=
  IsUnfinished g ∧ ¬IsBlocked g

public instance decidableIsChildOf (child parent : backlog.keys) :
    Decidable (child isChildOf parent) := by
  unfold IsChildOf
  infer_instance

public instance decidableComprises (parent child : backlog.keys) :
    Decidable (parent comprises child) := by
  unfold Comprises
  infer_instance

/--
Soft warning: `parent` is finished while one of its children is not.
-/
@[expose]
public def FinishedWithUnfinishedChild (parent : backlog.keys) : Prop :=
  IsFinished parent ∧ ∃ child : backlog.keys, child isChildOf parent ∧ IsUnfinished child

public instance decidableFinishedWithUnfinishedChild (parent : backlog.keys) :
    Decidable (FinishedWithUnfinishedChild parent) := by
  unfold FinishedWithUnfinishedChild
  infer_instance

end Goal

end
