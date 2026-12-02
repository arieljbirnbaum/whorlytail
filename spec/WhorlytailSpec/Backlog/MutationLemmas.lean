module

public import WhorlytailSpec.Backlog.Mutations

/-!
# Backlog mutation lemmas

How each mutation changes the keys, dependency edges, parent links, and goals.
-/

public section

variable {ι : Type} [DecidableEq ι] {τ δ : Type} [Instant τ] [Duration δ] [Time τ δ]

variable {backlog : Backlog (ι := ι) (τ := τ) (δ := δ)}

namespace Backlog

public theorem addDependency_keys (e : backlog.Dependency)
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj e.requisite e.dependent) :
    (backlog.addDependency e hacyclic).keys = backlog.keys :=
  rfl

public theorem removeDependency_keys (e : backlog.Dependency) :
    (backlog.removeDependency e).keys = backlog.keys :=
  rfl

public theorem setParent_keys (link : backlog.ParentLink)
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj link.child link.parent) :
    (backlog.setParent link hacyclic).keys = backlog.keys :=
  rfl

public theorem unsetParent_keys (child : backlog.keys) :
    (backlog.unsetParent child).keys = backlog.keys :=
  rfl

/-- Removing a freshly added edge restores the original dependency relation. -/
public theorem removeDependency_addDependency_adj (e : backlog.Dependency)
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj e.requisite e.dependent)
    (hfresh : ¬backlog.dependency.Adj e.dependent e.requisite) (a b : backlog.keys) :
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

public theorem unsetParent_setParent_child_parent? (link : backlog.ParentLink)
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj link.child link.parent) :
    ((backlog.setParent link hacyclic).unsetParent link.child).parent? link.child = none :=
  ite_eq_left rfl

public theorem unsetParent_setParent_parentKey?_of_ne (link : backlog.ParentLink)
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj link.child link.parent)
    (g : backlog.keys) (hne : g ≠ link.child) :
    ((backlog.setParent link hacyclic).unsetParent link.child).parentKey? g =
      backlog.parentKey? g := by
  simp only [parentKey?, unsetParent, setParent, hne, ↓reduceIte, ↓reduceDIte, addDependency]
  cases backlog.parent? g with
  | none => rfl
  | some p => rfl

public theorem unsetParent_setParent_parentKey? (link : backlog.ParentLink)
    (hacyclic : ¬Relation.ReflTransGen backlog.dependency.Adj link.child link.parent)
    (hnone : backlog.parent? link.child = none) (g : backlog.keys) :
    ((backlog.setParent link hacyclic).unsetParent link.child).parentKey? g =
      backlog.parentKey? g := by
  by_cases hg : g = link.child
  · subst hg
    unfold parentKey?
    rw [unsetParent_setParent_child_parent?, hnone]
    rfl
  · exact unsetParent_setParent_parentKey?_of_ne link hacyclic g hg

public theorem removeGoal_mem_keys (target : backlog.keys) {a : Uid ι} :
    a ∈ (backlog.removeGoal target).keys ↔ a ∈ backlog.keys ∧ a ≠ ↑target := by
  change a ∈ (backlog.goals.erase target.val).keys ↔ _
  rw [Finmap.mem_keys, Finmap.mem_erase, Finmap.mem_keys, and_comm]

public theorem removeGoal_adj (target : backlog.keys) {a b : Uid ι}
    (ha : a ∈ (backlog.removeGoal target).keys) (hb : b ∈ (backlog.removeGoal target).keys)
    (ha₀ : a ∈ backlog.keys) (hb₀ : b ∈ backlog.keys) :
    (backlog.removeGoal target).dependency.Adj ⟨a, ha⟩ ⟨b, hb⟩ ↔
      backlog.dependency.Adj ⟨a, ha₀⟩ ⟨b, hb₀⟩ :=
  Iff.rfl

public theorem removeGoal_parentKey? (target : backlog.keys) {g : Uid ι}
    (hg : g ∈ (backlog.removeGoal target).keys) (hg₀ : g ∈ backlog.keys) :
    ((backlog.removeGoal target).parentKey? ⟨g, hg⟩).map Subtype.val =
      (backlog.parentKey? ⟨g, hg₀⟩).bind fun p => if p = target then none else some ↑p := by
  simp only [parentKey?, Option.map_map, Option.bind_map]
  change
    ((backlog.parent? ⟨g, hg₀⟩).bind fun ⟨p, hp⟩ =>
        if hp' : (p : Uid ι) ∈ (backlog.goals.erase target.val).keys then
          some (⟨⟨(p : Uid ι), hp'⟩, _⟩ : {b : (backlog.goals.erase target.val).keys // _})
        else none).map (fun p => (p.val : Uid ι)) = _
  cases backlog.parent? ⟨g, hg₀⟩ with
  | none => rfl
  | some link =>
    obtain ⟨p, hp⟩ := link
    by_cases hpt : p = target
    · have hnot : (p : Uid ι) ∉ (backlog.goals.erase target.val).keys := fun hin =>
        ((removeGoal_mem_keys target).mp hin).2 (congrArg Subtype.val hpt)
      simp [hpt]
    · have hpu : (p : Uid ι) ≠ target := fun h => hpt (Subtype.ext h)
      have hin : (p : Uid ι) ∈ (backlog.goals.erase target.val).keys :=
        (removeGoal_mem_keys target).mpr ⟨p.property, hpu⟩
      simp [hpt]

public theorem updateGoal_keys (target : backlog.keys) (f : Goal τ δ → Goal τ δ) :
    (backlog.updateGoal target f).keys = backlog.keys :=
  Finmap.keys_replace _ _ _

public theorem updateGoal_adj (target : backlog.keys) (f : Goal τ δ → Goal τ δ) {a b : Uid ι}
    (ha : a ∈ (backlog.updateGoal target f).keys) (hb : b ∈ (backlog.updateGoal target f).keys)
    (ha₀ : a ∈ backlog.keys) (hb₀ : b ∈ backlog.keys) :
    (backlog.updateGoal target f).dependency.Adj ⟨a, ha⟩ ⟨b, hb⟩ ↔
      backlog.dependency.Adj ⟨a, ha₀⟩ ⟨b, hb₀⟩ :=
  Iff.rfl

public theorem updateGoal_parentKey? (target : backlog.keys) (f : Goal τ δ → Goal τ δ)
    {g : Uid ι} (hg : g ∈ (backlog.updateGoal target f).keys) (hg₀ : g ∈ backlog.keys) :
    ((backlog.updateGoal target f).parentKey? ⟨g, hg⟩).map Subtype.val =
      (backlog.parentKey? ⟨g, hg₀⟩).map Subtype.val := by
  cases hparent : backlog.parent? ⟨g, hg₀⟩ with
  | none => simp [parentKey?, updateGoal, hparent]
  | some link => simp [parentKey?, updateGoal, hparent]

public theorem updateGoal_get_self (target : backlog.keys) (f : Goal τ δ → Goal τ δ)
    (h : ↑target ∈ (backlog.updateGoal target f).keys) :
    (backlog.updateGoal target f).goals.get ⟨target, h⟩ = f (backlog.goals.get target) :=
  Finmap.get_replace_self h

public theorem updateGoal_get_of_ne (target : backlog.keys) (f : Goal τ δ → Goal τ δ)
    {a : Uid ι} (hne : a ≠ ↑target) (ha : a ∈ (backlog.updateGoal target f).keys)
    (ha₀ : a ∈ backlog.keys) :
    (backlog.updateGoal target f).goals.get ⟨a, ha⟩ = backlog.goals.get ⟨a, ha₀⟩ :=
  Finmap.get_replace_of_ne ⟨a, ha⟩ hne

end Backlog

end
