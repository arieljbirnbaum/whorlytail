module

public import Mathlib.Combinatorics.Digraph.Basic
public import WhorlytailSpec.Domain
public import WhorlytailSpec.Finmap
public import WhorlytailSpec.Goal.Basic
public import WhorlytailSpec.Id
/-!
# Backlog

The backlog is the hierarchical collection of goals; it can hold several root hierarchies.
Finmap-backed goals with a well-founded dependency digraph and parent links. Each parent link
carries a dependency edge.
-/

public section

/-- The hierarchical collection of goals, possibly with several root hierarchies. -/
structure Backlog (D : Domain) where
  goals : Finmap fun _ : D.Uid => D.Goal
  dependency : Digraph goals.keys
  /-- Decidable edges, carried by every mutation, so derived relations stay computable. -/
  [decidableDependency : DecidableRel dependency.Adj]
  deps_well_founded : WellFounded (flip dependency.Adj)
  parent? : (g : goals.keys) → Option { b : goals.keys // dependency.Adj b g }

attribute [instance] Backlog.decidableDependency

variable {D : Domain}

/-- The uids of the goals in the backlog. -/
abbrev Backlog.keys (backlog : Backlog D) : Finset D.Uid :=
  backlog.goals.keys

variable {backlog : Backlog D}

/-- `g`'s parent, forgetting the dependency edge that the parent link carries. -/
@[expose]
def Backlog.parentKey? (g : backlog.keys) : Option backlog.keys :=
  (backlog.parent? g).map Subtype.val

namespace Goal

@[expose]
def Requires :=
  backlog.dependency.Adj

scoped infix:50 " requires " => Requires

instance decidableRequires (a b : backlog.keys) : Decidable (a requires b) := by
  unfold Requires
  infer_instance

/--
`child isChildOf parent`: `child`'s parent link points at `parent`.
Kept deliberately as the flipped-argument reading of `Comprises`, for readability.
-/
@[expose]
def IsChildOf (child parent : backlog.keys) : Prop :=
  backlog.parentKey? child = some parent

scoped infix:50 " isChildOf " => IsChildOf

/--
`parent comprises child`: `child`'s parent link points at `parent`.
Kept deliberately as the flipped-argument reading of `IsChildOf`, for readability.
-/
@[expose]
def Comprises (parent child : backlog.keys) : Prop :=
  child isChildOf parent

scoped infix:50 " comprises " => Comprises

def IsDescendantOf :=
  Relation.TransGen (IsChildOf (backlog := backlog))

scoped infix:50 " isDescendantOf " => IsDescendantOf

instance decidableIsChildOf (child parent : backlog.keys) :
    Decidable (child isChildOf parent) := by
  unfold IsChildOf
  infer_instance

instance decidableComprises (parent child : backlog.keys) :
    Decidable (parent comprises child) := by
  unfold Comprises
  infer_instance

end Goal

end
