module

public import Mathlib.Combinatorics.Digraph.Basic
public import Mathlib.Data.Fintype.Sets
public import WhorlytailSpec.Finmap
public import WhorlytailSpec.Goal.Basic
public import WhorlytailSpec.Id
public import WhorlytailSpec.Time
public import WhorlytailSpec.WellFounded

/-!
# Backlog

The backlog is the hierarchical collection of goals; it can hold several root hierarchies.
Finmap-backed goals with a well-founded dependency digraph, parent links,
blocking / readiness, and backlog mutations.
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

variable {backlog : Backlog (ι := ι) (τ := τ) (δ := δ)}

public def Backlog.get (g : backlog.goals.keys) : Goal τ δ :=
  backlog.goals.get ↑g g.property

namespace Goal

public def Requires :=
  backlog.dependency.Adj

scoped infix:50 " requires " => Requires

public def parent? :=
  backlog.parent?

/--
`parent comprises child`: `child`'s parent link points at `parent`.
Kept deliberately as the flipped-argument reading of `IsChildOf`, for readability.
-/
public def Comprises (parent child : backlog.goals.keys) : Prop :=
  ∃ h, parent? child = some ⟨parent, h⟩

scoped infix:50 " comprises " => Comprises

@[expose]
public def isFinished (g : backlog.goals.keys) : Prop :=
  (backlog.get g).status.isFinished

@[expose]
public def isUnfinished (g : backlog.goals.keys) : Prop :=
  (backlog.get g).status.isUnfinished

public def needsAction (g : backlog.goals.keys) : Prop :=
  (backlog.get g).status = .needsAction

@[expose]
public def ImmediatelyBlocks (blocker blocked : backlog.goals.keys) : Prop :=
  isUnfinished blocker ∧ blocked requires blocker

scoped infix:50 " immediatelyBlocks " => ImmediatelyBlocks

@[expose]
public def Blocks :=
  Relation.TransGen (ImmediatelyBlocks (backlog := backlog))

scoped infix:50 " blocks " => Blocks

public instance decidableIsFinished (g : backlog.goals.keys) : Decidable (isFinished g) :=
  inferInstanceAs <| Decidable (backlog.get g).status.isFinished

public instance decidableIsUnfinished (g : backlog.goals.keys) : Decidable (isUnfinished g) :=
  inferInstanceAs <| Decidable (¬isFinished g)

public instance decidableNeedsAction (g : backlog.goals.keys) : Decidable (needsAction g) :=
  inferInstanceAs <| Decidable ((backlog.get g).status = .needsAction)

public instance decidableRequires (a b : backlog.goals.keys) : Decidable (a requires b) :=
  inferInstanceAs <| Decidable (backlog.dependency.Adj a b)

public instance decidableImmediatelyBlocks (blocker blocked : backlog.goals.keys) :
    Decidable (ImmediatelyBlocks blocker blocked) :=
  show Decidable (isUnfinished blocker ∧ blocked requires blocker) from
    letI := decidableIsUnfinished blocker
    letI := decidableRequires blocked blocker
    inferInstance

/-- Instantiates the general finite `TransGen` decidability theorem. -/
public instance decidableBlocks (g d : backlog.goals.keys) : Decidable (g blocks d) :=
  show Decidable (Relation.TransGen (ImmediatelyBlocks (backlog := backlog)) g d) from
    Relation.decidable_transGen (r := ImmediatelyBlocks (backlog := backlog)) g d

public theorem blocksWellFounded : WellFounded (Blocks (backlog := backlog)) :=
  WellFounded.transGen <| WellFounded.mono backlog.deps_well_founded fun _ _ h => h.2

public theorem not_blocks_self (g : backlog.goals.keys) : ¬g blocks g :=
  (blocksWellFounded.irrefl).irrefl g

public theorem blocks_trans {a b c : backlog.goals.keys} (hab : a blocks b) (hbc : b blocks c) :
    a blocks c := by
  unfold Blocks at *
  exact Relation.TransGen.trans hab hbc

public theorem downstreamWellFounded : WellFounded fun (d g : backlog.goals.keys) => g blocks d :=
  Finite.wellFounded_flip_iff.mpr blocksWellFounded

/--
`child isChildOf parent`: `child`'s parent link points at `parent`.
Kept deliberately as the flipped-argument reading of `Comprises`, for readability.
-/
public def IsChildOf (child parent : backlog.goals.keys) : Prop :=
  ∃ h, parent? child = some ⟨parent, h⟩

scoped infix:50 " isChildOf " => IsChildOf

public def IsDescendantOf :=
  Relation.TransGen (IsChildOf (backlog := backlog))

scoped infix:50 " isDescendantOf " => IsDescendantOf

public def children (parent : backlog.goals.keys) :=
  { child : backlog.goals.keys // child isChildOf parent }

public def descendants (ancestor : backlog.goals.keys) :=
  { descendant : backlog.goals.keys // descendant isDescendantOf ancestor }

public def unfinishedDescendants (g : backlog.goals.keys) :=
  { c : backlog.goals.keys // c isDescendantOf g ∧ isUnfinished c }

public def isBlocked (g : backlog.goals.keys) : Prop :=
  ∃ b : backlog.goals.keys, b blocks g

public def isReady (g : backlog.goals.keys) : Prop :=
  isUnfinished g ∧ ¬isBlocked g

public instance decidableIsChildOf (child parent : backlog.goals.keys) :
    Decidable (child isChildOf parent) :=
  decidable_of_iff ((backlog.parent? child).map Subtype.val = some parent) <| by
    unfold IsChildOf Goal.parent?
    cases backlog.parent? child with
    | none => simp
    | some link =>
      obtain ⟨linkedParent, hlink⟩ := link
      constructor
      · intro hsame
        simp only [Option.map_some, Option.some.injEq] at hsame
        subst hsame
        exact ⟨hlink, rfl⟩
      · rintro ⟨_, hsame⟩
        simp only [Option.some.injEq, Subtype.mk.injEq] at hsame
        simp [hsame]

/--
Soft warning: `parent` is finished while one of its children is not.
-/
@[expose]
public def finishedWithUnfinishedChild (parent : backlog.goals.keys) : Prop :=
  isFinished parent ∧ ∃ child : backlog.goals.keys, child isChildOf parent ∧ isUnfinished child

public instance decidableFinishedWithUnfinishedChild (parent : backlog.goals.keys) :
    Decidable (finishedWithUnfinishedChild parent) :=
  inferInstanceAs <|
    Decidable
      (isFinished parent ∧
        ∃ child : backlog.goals.keys, child isChildOf parent ∧ isUnfinished child)

end Goal

namespace Backlog

public def nextGoals :=
  { goal : backlog.goals.keys // Goal.isReady goal }

/-!
### Mutations

Mutations apply the requested change plus only the minimal adjustments needed to maintain the
hard invariants. For example, `unsetParent` intentionally leaves the dependency edge in place.
-/

/-- Insert a fresh goal with no dependencies or parent. -/
@[expose]
public def addGoal (uid : Uid ι) (goal : Goal τ δ) (_h : uid ∉ backlog.goals.keys) :
    Backlog (ι := ι) (τ := τ) (δ := δ) :=
  let goals' := backlog.goals.insert uid goal
  have mem_new_of_old {x : Uid ι} (hx : x ∈ backlog.goals.keys) : x ∈ goals'.keys := by
    rw [Finmap.mem_keys, Finmap.mem_insert]
    exact Or.inr (Finmap.mem_keys.mp hx)
  { goals := goals'
    dependency := { Adj := fun a b => Relation.extend backlog.dependency.Adj ↑a ↑b }
    deps_well_founded :=
      Finite.wellFounded_flip_iff.mpr <|
        (WellFounded.extend (Finite.wellFounded_flip_iff.mp backlog.deps_well_founded)).onFun
    parent? := fun g =>
      if hg : ↑g ∈ backlog.goals.keys then
        (backlog.parent? ⟨↑g, hg⟩).map fun ⟨p, hp⟩ =>
          ⟨⟨↑p, mem_new_of_old p.property⟩, ⟨p.property, hg, hp⟩⟩
      else none }

/-- Update an existing goal by applying `f`. Dependencies and parent links are unchanged. -/
@[expose]
public def updateGoal (uid : Uid ι) (f : Goal τ δ → Goal τ δ) (h : uid ∈ backlog.goals.keys) :
    Backlog (ι := ι) (τ := τ) (δ := δ) :=
  let old := backlog.goals.get uid h
  let goals' := backlog.goals.replace uid (f old)
  have mem_old_of_new {x : Uid ι} (hx : x ∈ goals'.keys) : x ∈ backlog.goals.keys := by
    rwa [Finmap.keys_replace] at hx
  have mem_new_of_old {x : Uid ι} (hx : x ∈ backlog.goals.keys) : x ∈ goals'.keys := by
    rwa [Finmap.keys_replace]
  let embed : goals'.keys → backlog.goals.keys := fun g => ⟨↑g, mem_old_of_new g.property⟩
  { goals := goals'
    dependency := { Adj := fun a b => backlog.dependency.Adj (embed a) (embed b) }
    deps_well_founded := WellFounded.onFun (f := embed) backlog.deps_well_founded
    parent? := fun g =>
      (backlog.parent? (embed g)).map fun ⟨p, hp⟩ =>
        ⟨⟨↑p, mem_new_of_old p.property⟩, by
          change backlog.dependency.Adj (embed ⟨↑p, mem_new_of_old p.property⟩) (embed g)
          convert hp⟩ }

/--
Remove a goal, dropping incident dependency edges and clearing `parent?` links
that pointed at it.
-/
@[expose]
public def removeGoal (uid : Uid ι) (_h : uid ∈ backlog.goals.keys) :
    Backlog (ι := ι) (τ := τ) (δ := δ) :=
  let goals' := backlog.goals.erase uid
  have mem_old_of_new {x : Uid ι} (hx : x ∈ goals'.keys) : x ∈ backlog.goals.keys := by
    rw [Finmap.mem_keys] at hx ⊢
    exact (Finmap.mem_erase.mp hx).2
  let embed : goals'.keys → backlog.goals.keys := fun g => ⟨↑g, mem_old_of_new g.property⟩
  { goals := goals'
    dependency := { Adj := fun a b => backlog.dependency.Adj (embed a) (embed b) }
    deps_well_founded := WellFounded.onFun (f := embed) backlog.deps_well_founded
    parent? := fun g =>
      (backlog.parent? (embed g)).bind fun ⟨p, hp⟩ =>
        if hp' : ↑p ∈ goals'.keys then
          some
            ⟨⟨↑p, hp'⟩, by
              change backlog.dependency.Adj (embed ⟨↑p, hp'⟩) (embed g)
              convert hp⟩
        else none }

/-- A dependency edge: `dependent` requires `requisite`. -/
public structure Dependency where
  dependent : backlog.goals.keys
  requisite : backlog.goals.keys

/--
Add a dependency edge, given that it does not create a cycle
(`requisite` cannot already reach `dependent` in the requires graph).
-/
@[expose]
public def addDependency (e : Dependency (backlog := backlog))
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj e.requisite e.dependent) :
    Backlog (ι := ι) (τ := τ) (δ := δ)
    where
  goals := backlog.goals
  dependency := { Adj := Relation.withEdge e.dependent e.requisite backlog.dependency.Adj }
  deps_well_founded :=
    Finite.wellFounded_flip_iff.mpr <|
      WellFounded.withEdge (Finite.wellFounded_flip_iff.mp backlog.deps_well_founded) hacyclic
  parent? := fun g => (backlog.parent? g).map fun ⟨p, hp⟩ => ⟨p, Or.inl hp⟩

/--
Remove a dependency edge (idempotent). If that edge was also the child's
`parent?` link, the parent is cleared.
-/
@[expose]
public def removeDependency (e : Dependency (backlog := backlog)) :
    Backlog (ι := ι) (τ := τ) (δ := δ) where
  goals := backlog.goals
  dependency :=
    { Adj := fun a b => backlog.dependency.Adj a b ∧ ¬(a = e.dependent ∧ b = e.requisite) }
  deps_well_founded := WellFounded.mono backlog.deps_well_founded fun _ _ h => h.1
  parent? := fun g =>
    (backlog.parent? g).bind fun ⟨p, hp⟩ =>
      if h : p = e.dependent ∧ g = e.requisite then none else some ⟨p, ⟨hp, h⟩⟩

/-- Parent link: `parent` comprises `child` (and `parent` requires `child`). -/
public structure ParentLink where
  child : backlog.goals.keys
  parent : backlog.goals.keys

/--
Set `child`'s parent, adding the `parent → child` dependency if needed.
Any previous parent of `child` is overwritten.
-/
@[expose]
public def setParent (link : ParentLink (backlog := backlog))
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj link.child link.parent) :
    Backlog (ι := ι) (τ := τ) (δ := δ) :=
  let s1 := backlog.addDependency ⟨link.parent, link.child⟩ hacyclic
  { goals := s1.goals
    dependency := s1.dependency
    deps_well_founded := s1.deps_well_founded
    parent? := fun g =>
      if h : (g : Uid ι) = (link.child : Uid ι) then
        some
          ⟨link.parent, by
            have hg : g = link.child := Subtype.ext h
            subst hg
            exact Or.inr ⟨rfl, rfl⟩⟩
      else s1.parent? g }

/-- Clear `child`'s parent (idempotent). Does not remove the dependency edge. -/
@[expose]
public def unsetParent (child : backlog.goals.keys) : Backlog (ι := ι) (τ := τ) (δ := δ) where
  goals := backlog.goals
  dependency := backlog.dependency
  deps_well_founded := backlog.deps_well_founded
  parent? := fun g => if (g : Uid ι) = (child : Uid ι) then none else backlog.parent? g

public theorem addDependency_keys (e : Dependency (backlog := backlog))
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj e.requisite e.dependent) :
    (backlog.addDependency e hacyclic).goals.keys = backlog.goals.keys :=
  rfl

public theorem removeDependency_keys (e : Dependency (backlog := backlog)) :
    (backlog.removeDependency e).goals.keys = backlog.goals.keys :=
  rfl

public theorem setParent_keys (link : ParentLink (backlog := backlog))
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj link.child link.parent) :
    (backlog.setParent link hacyclic).goals.keys = backlog.goals.keys :=
  rfl

public theorem unsetParent_keys (child : backlog.goals.keys) :
    (backlog.unsetParent child).goals.keys = backlog.goals.keys :=
  rfl

/-- Removing a freshly added edge restores the original dependency relation. -/
public theorem removeDependency_addDependency_adj (e : Dependency (backlog := backlog))
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj e.requisite e.dependent)
    (hfresh : ¬backlog.dependency.Adj e.dependent e.requisite) (a b : backlog.goals.keys) :
    ((backlog.addDependency e hacyclic).removeDependency
        { dependent := e.dependent, requisite := e.requisite }).dependency.Adj a b ↔
      backlog.dependency.Adj a b := by
  constructor
  · rintro ⟨hadj | ⟨hdependent, hrequisite⟩, hne⟩
    · exact hadj
    · exact absurd ⟨hdependent, hrequisite⟩ hne
  · intro hadj
    refine ⟨Or.inl hadj, ?_⟩
    rintro ⟨rfl, rfl⟩
    exact hfresh hadj

public theorem unsetParent_setParent_child_parent? (link : ParentLink (backlog := backlog))
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj link.child link.parent) :
    ((backlog.setParent link hacyclic).unsetParent link.child).parent? link.child = none := by
  simp [unsetParent]

public theorem unsetParent_setParent_parent?_of_ne (link : ParentLink (backlog := backlog))
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj link.child link.parent)
    (g : backlog.goals.keys) (hne : (g : Uid ι) ≠ link.child) :
    (((backlog.setParent link hacyclic).unsetParent link.child).parent? g).map Subtype.val =
      (backlog.parent? g).map Subtype.val := by
  simp only [unsetParent, setParent, hne, ↓reduceIte, ↓reduceDIte, addDependency]
  cases backlog.parent? g with
  | none => rfl
  | some p => rfl

public theorem unsetParent_setParent_parent? (link : ParentLink (backlog := backlog))
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj link.child link.parent)
    (hnone : backlog.parent? link.child = none) (g : backlog.goals.keys) :
    (((backlog.setParent link hacyclic).unsetParent link.child).parent? g).map Subtype.val =
      (backlog.parent? g).map Subtype.val := by
  by_cases hg : (g : Uid ι) = link.child
  · have hchild : g = link.child := Subtype.ext hg
    subst hchild
    rw [unsetParent_setParent_child_parent?, hnone]
    rfl
  · exact unsetParent_setParent_parent?_of_ne link hacyclic g hg

public theorem removeGoal_mem_keys (uid : Uid ι) (hmem : uid ∈ backlog.goals.keys) {a : Uid ι} :
    a ∈ (backlog.removeGoal uid hmem).goals.keys ↔ a ∈ backlog.goals.keys ∧ a ≠ uid := by
  change a ∈ (backlog.goals.erase uid).keys ↔ _
  rw [Finmap.mem_keys, Finmap.mem_erase, Finmap.mem_keys, and_comm]

public theorem removeGoal_adj (uid : Uid ι) (hmem : uid ∈ backlog.goals.keys)
    {a b : Uid ι} (ha : a ∈ (backlog.removeGoal uid hmem).goals.keys)
    (hb : b ∈ (backlog.removeGoal uid hmem).goals.keys)
    (ha₀ : a ∈ backlog.goals.keys) (hb₀ : b ∈ backlog.goals.keys) :
    (backlog.removeGoal uid hmem).dependency.Adj ⟨a, ha⟩ ⟨b, hb⟩ ↔
      backlog.dependency.Adj ⟨a, ha₀⟩ ⟨b, hb₀⟩ :=
  Iff.rfl

public theorem removeGoal_parent? (uid : Uid ι) (hmem : uid ∈ backlog.goals.keys)
    {g : Uid ι} (hg : g ∈ (backlog.removeGoal uid hmem).goals.keys)
    (hg₀ : g ∈ backlog.goals.keys) :
    ((backlog.removeGoal uid hmem).parent? ⟨g, hg⟩).map (fun p => (p.val : Uid ι)) =
      (backlog.parent? ⟨g, hg₀⟩).bind fun p =>
        if (p.val : Uid ι) = uid then none else some (p.val : Uid ι) := by
  change
    ((backlog.parent? ⟨g, hg₀⟩).bind fun ⟨p, hp⟩ =>
        if hp' : (p : Uid ι) ∈ (backlog.goals.erase uid).keys then
          some (⟨⟨(p : Uid ι), hp'⟩, _⟩ : {b : (backlog.goals.erase uid).keys // _})
        else none).map (fun p => (p.val : Uid ι)) = _
  cases backlog.parent? ⟨g, hg₀⟩ with
  | none => rfl
  | some link =>
    obtain ⟨p, hp⟩ := link
    by_cases hpu : (p : Uid ι) = uid
    · have hnot : (p : Uid ι) ∉ (backlog.goals.erase uid).keys := fun hin =>
        ((removeGoal_mem_keys uid hmem).mp hin).2 hpu
      simp [hpu]
    · have hin : (p : Uid ι) ∈ (backlog.goals.erase uid).keys :=
        (removeGoal_mem_keys uid hmem).mpr ⟨p.property, hpu⟩
      simp [hpu]

public theorem updateGoal_keys (uid : Uid ι) (f : Goal τ δ → Goal τ δ)
    (hmem : uid ∈ backlog.goals.keys) :
    (backlog.updateGoal uid f hmem).goals.keys = backlog.goals.keys :=
  Finmap.keys_replace _ _ _

public theorem updateGoal_adj (uid : Uid ι) (f : Goal τ δ → Goal τ δ)
    (hmem : uid ∈ backlog.goals.keys)
    {a b : Uid ι} (ha : a ∈ (backlog.updateGoal uid f hmem).goals.keys)
    (hb : b ∈ (backlog.updateGoal uid f hmem).goals.keys)
    (ha₀ : a ∈ backlog.goals.keys) (hb₀ : b ∈ backlog.goals.keys) :
    (backlog.updateGoal uid f hmem).dependency.Adj ⟨a, ha⟩ ⟨b, hb⟩ ↔
      backlog.dependency.Adj ⟨a, ha₀⟩ ⟨b, hb₀⟩ :=
  Iff.rfl

public theorem updateGoal_parent? (uid : Uid ι) (f : Goal τ δ → Goal τ δ)
    (hmem : uid ∈ backlog.goals.keys)
    {g : Uid ι} (hg : g ∈ (backlog.updateGoal uid f hmem).goals.keys)
    (hg₀ : g ∈ backlog.goals.keys) :
    ((backlog.updateGoal uid f hmem).parent? ⟨g, hg⟩).map (fun p => (p.val : Uid ι)) =
      (backlog.parent? ⟨g, hg₀⟩).map (fun p => (p.val : Uid ι)) := by
  cases hparent : backlog.parent? ⟨g, hg₀⟩ with
  | none => simp [updateGoal, hparent]
  | some link => simp [updateGoal, hparent]

public theorem updateGoal_get_self (uid : Uid ι) (f : Goal τ δ → Goal τ δ)
    (hmem : uid ∈ backlog.goals.keys)
    (hmem' : uid ∈ (backlog.updateGoal uid f hmem).goals.keys) :
    Backlog.get (backlog := backlog.updateGoal uid f hmem) ⟨uid, hmem'⟩ =
      f (Backlog.get (backlog := backlog) ⟨uid, hmem⟩) :=
  Finmap.get_replace_self uid _ backlog.goals hmem hmem'

public theorem updateGoal_get_of_ne (uid : Uid ι) (f : Goal τ δ → Goal τ δ)
    (hmem : uid ∈ backlog.goals.keys) {a : Uid ι} (hne : a ≠ uid)
    (ha : a ∈ (backlog.updateGoal uid f hmem).goals.keys) (ha₀ : a ∈ backlog.goals.keys) :
    Backlog.get (backlog := backlog.updateGoal uid f hmem) ⟨a, ha⟩ =
      Backlog.get (backlog := backlog) ⟨a, ha₀⟩ :=
  Finmap.get_replace_of_ne hne ha ha₀

end Backlog

end
