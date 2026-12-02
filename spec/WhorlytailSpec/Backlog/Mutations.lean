module

public import WhorlytailSpec.Backlog.Basic

/-!
# Backlog mutations

Mutations apply the requested change plus only the minimal adjustments needed to maintain the
hard invariants. For example, `unsetParent` intentionally leaves the dependency edge in place.
-/

public section

variable {ι : Type} [DecidableEq ι] {τ δ : Type} [Instant τ] [Duration δ] [Time τ δ]

variable {backlog : Backlog (ι := ι) (τ := τ) (δ := δ)}

namespace Backlog

/-- Insert a fresh goal with no dependencies or parent. -/
@[expose]
public def addGoal (uid : Uid ι) (goal : Goal τ δ) (_h : uid ∉ backlog.keys) :
    Backlog (ι := ι) (τ := τ) (δ := δ) :=
  let goals' := backlog.goals.insert uid goal
  have mem_new_of_old {x : Uid ι} (hx : x ∈ backlog.keys) : x ∈ goals'.keys := by
    rw [Finmap.mem_keys, Finmap.mem_insert]
    exact Or.inr (Finmap.mem_keys.mp hx)
  { goals := goals'
    dependency := { Adj := fun a b => Relation.extend backlog.dependency.Adj ↑a ↑b }
    deps_well_founded :=
      Finite.wellFounded_flip_iff.mpr <|
        (WellFounded.extend (Finite.wellFounded_flip_iff.mp backlog.deps_well_founded)).onFun
    parent? := fun g =>
      if hg : ↑g ∈ backlog.keys then
        (backlog.parent? ⟨↑g, hg⟩).map fun ⟨p, hp⟩ =>
          ⟨⟨↑p, mem_new_of_old p.property⟩, ⟨p.property, hg, hp⟩⟩
      else none }

/-- Update an existing goal by applying `f`. Dependencies and parent links are unchanged. -/
@[expose]
public def updateGoal (target : backlog.keys) (f : Goal τ δ → Goal τ δ) :
    Backlog (ι := ι) (τ := τ) (δ := δ) :=
  let goals' := backlog.goals.replace target.val (f (backlog.goals.get target))
  have mem_old_of_new {x : Uid ι} (hx : x ∈ goals'.keys) : x ∈ backlog.keys := by
    rwa [Finmap.keys_replace] at hx
  have mem_new_of_old {x : Uid ι} (hx : x ∈ backlog.keys) : x ∈ goals'.keys := by
    rwa [Finmap.keys_replace]
  let embed : goals'.keys → backlog.keys := fun g => ⟨↑g, mem_old_of_new g.property⟩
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
public def removeGoal (target : backlog.keys) : Backlog (ι := ι) (τ := τ) (δ := δ) :=
  let goals' := backlog.goals.erase target.val
  have mem_old_of_new {x : Uid ι} (hx : x ∈ goals'.keys) : x ∈ backlog.keys := by
    rw [Finmap.mem_keys] at hx ⊢
    exact (Finmap.mem_erase.mp hx).2
  let embed : goals'.keys → backlog.keys := fun g => ⟨↑g, mem_old_of_new g.property⟩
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
public structure Dependency (backlog : Backlog (ι := ι) (τ := τ) (δ := δ)) where
  dependent : backlog.keys
  requisite : backlog.keys

/--
Add a dependency edge, given that it does not create a cycle
(`requisite` cannot already reach `dependent` in the requires graph).
-/
@[expose]
public def addDependency (e : backlog.Dependency)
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
public def removeDependency (e : backlog.Dependency) :
    Backlog (ι := ι) (τ := τ) (δ := δ) where
  goals := backlog.goals
  dependency :=
    { Adj := fun a b => backlog.dependency.Adj a b ∧ ¬(a = e.dependent ∧ b = e.requisite) }
  deps_well_founded := WellFounded.mono backlog.deps_well_founded fun _ _ h => h.1
  parent? := fun g =>
    (backlog.parent? g).bind fun ⟨p, hp⟩ =>
      if h : p = e.dependent ∧ g = e.requisite then none else some ⟨p, ⟨hp, h⟩⟩

/-- Parent link: `parent` comprises `child` (and `parent` requires `child`). -/
public structure ParentLink (backlog : Backlog (ι := ι) (τ := τ) (δ := δ)) where
  child : backlog.keys
  parent : backlog.keys

/--
Set `child`'s parent, adding the `parent → child` dependency if needed.
Any previous parent of `child` is overwritten.
-/
@[expose]
public def setParent (link : backlog.ParentLink)
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj link.child link.parent) :
    Backlog (ι := ι) (τ := τ) (δ := δ) :=
  let s1 := backlog.addDependency ⟨link.parent, link.child⟩ hacyclic
  { goals := s1.goals
    dependency := s1.dependency
    deps_well_founded := s1.deps_well_founded
    parent? := fun (g : backlog.keys) =>
      if h : g = link.child then
        some
          ⟨link.parent, by
            subst h
            exact Or.inr ⟨rfl, rfl⟩⟩
      else s1.parent? g }

/-- Clear `child`'s parent (idempotent). Does not remove the dependency edge. -/
@[expose]
public def unsetParent (child : backlog.keys) : Backlog (ι := ι) (τ := τ) (δ := δ) where
  goals := backlog.goals
  dependency := backlog.dependency
  deps_well_founded := backlog.deps_well_founded
  parent? := fun g => if g = child then none else backlog.parent? g

end Backlog

end
