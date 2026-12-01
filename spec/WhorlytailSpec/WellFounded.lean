module

public import Mathlib.Data.Finset.Card
public import Mathlib.Data.Finset.Union
public import Mathlib.Data.Fintype.EquivFin
public import Mathlib.Logic.Relation
public import Mathlib.Order.WellFounded

/-!
# Well-foundedness helpers

- On a finite carrier, an infinite descending chain is the same as a cycle
  (`Relation.TransGen r x x`). Consequently a relation is well-founded iff it is
  acyclic, and therefore iff its opposite is well-founded.
- Extending a well-founded relation from a subtype to its ambient type (isolating
  points outside the subtype) preserves well-foundedness.
- Adjoining a single directed edge that does not close a cycle preserves
  acyclicity, hence (on a finite carrier) well-foundedness.
- On a finite carrier with decidable `r`, `ReflTransGen r` and `TransGen r` are
  decidable (forward-reachability fixpoint / `TransGen.head'_iff`).
-/

variable {α : Type*} {r : α → α → Prop}

namespace Relation

/--
Extend a relation on `{x // p x}` to the ambient type `β`: steps exist only
between points satisfying `p`, and agree with `r` there. Points outside the
subtype are isolated.
-/
public abbrev extend {β : Type*} {p : β → Prop} (r : Subtype p → Subtype p → Prop) : β → β → Prop :=
  fun a b => ∃ (ha : p a) (hb : p b), r ⟨a, ha⟩ ⟨b, hb⟩

/-- Adjoin a single directed edge `a → b`. -/
public abbrev withEdge (a b : α) (r : α → α → Prop) : α → α → Prop := fun x y =>
  r x y ∨ x = a ∧ y = b

theorem TransGen.withEdge_cases {a b x y : α} (h : TransGen (withEdge a b r) x y) :
    TransGen r x y ∨ ReflTransGen r x a ∧ ReflTransGen r b y := by
  induction h with
  | single hxy =>
    rcases hxy with hr | ⟨rfl, rfl⟩
    · exact Or.inl (single hr)
    · exact Or.inr ⟨.refl, .refl⟩
  | tail _ hyz ih =>
    rcases hyz with hr | ⟨rfl, rfl⟩
    · rcases ih with hxy | ⟨hxa, hby⟩
      · exact Or.inl (hxy.tail hr)
      · exact Or.inr ⟨hxa, hby.tail hr⟩
    · rcases ih with hxa | ⟨hxa, _hba⟩
      · exact Or.inr ⟨hxa.to_reflTransGen, .refl⟩
      · exact Or.inr ⟨hxa, .refl⟩

/--
If `r` is acyclic and there is no `r`-path from `b` to `a` (including the empty
path when `a = b`), adjoining the edge `a → b` stays acyclic.

Mathlib has the undirected `SimpleGraph.IsAcyclic.sup_edge_of_not_reachable`;
`Digraph` currently has no acyclicity API, and there is no directed-relation form.
-/
public theorem acyclic_withEdge {a b : α} (hacyc : ∀ x, ¬TransGen r x x)
    (hpath : ¬ReflTransGen r b a) : ∀ x, ¬TransGen (withEdge a b r) x x := by
  intro x hx
  rcases TransGen.withEdge_cases hx with hcycle | ⟨hxa, hbx⟩
  · exact hacyc x hcycle
  · exact hpath (hbx.trans hxa)

end Relation

namespace WellFounded

/--
If `r` is well-founded on a subtype of `β`, then `Relation.extend r` is
well-founded on `β`.
-/
public theorem extend {β : Type*} {p : β → Prop} {r : Subtype p → Subtype p → Prop}
    (hr : WellFounded r) : WellFounded (Relation.extend r) := by
  refine ⟨fun x => ?_⟩
  classical
  by_cases hx : p x
  · suffices ∀ (y : Subtype p), Acc r y → Acc (Relation.extend r) y.val from
      this _ (hr.apply ⟨x, hx⟩)
    intro y hy
    induction hy with
    | intro y _ ih =>
      exact
        Acc.intro y.val fun z hz => by
          obtain ⟨hzp, hyp, hrel⟩ := hz
          have : y = ⟨y.val, hyp⟩ := Subtype.ext rfl
          exact ih ⟨z, hzp⟩ (this ▸ hrel)
  · exact
      Acc.intro x fun y hy => by
        obtain ⟨_, hxp, _⟩ := hy
        exact (hx hxp).elim

end WellFounded

namespace Relation.TransGen

/-- Consecutive steps of a descending chain compose into the transitive closure. -/
public theorem of_descending_chain (f : ℕ → α) (hf : ∀ n, r (f (n + 1)) (f n)) {i j : ℕ}
    (hij : i < j) : TransGen r (f j) (f i) := by
  induction j generalizing i with
  | zero => exact (Nat.not_lt_zero i hij).elim
  | succ j ih =>
    cases Nat.eq_or_lt_of_le (Nat.le_of_lt_succ hij) with
    | inl h =>
      subst h
      exact single (hf _)
    | inr hlt => exact head (hf j) (ih hlt)

end Relation.TransGen

namespace Relation

open Finset

/-- One step of forward reachability: add all `r`-successors. -/
public def reachStep (r : α → α → Prop) [DecidableRel r] [DecidableEq α] [Fintype α]
    (s : Finset α) : Finset α :=
  s ∪ s.biUnion fun x => univ.filter fun y => r x y

section DecidableTransGen

variable [Fintype α] [DecidableEq α] [DecidableRel r]

theorem subset_reachStep (s : Finset α) : s ⊆ reachStep r s :=
  subset_union_left

theorem mem_reachStep {s : Finset α} {y : α} :
    y ∈ reachStep r s ↔ y ∈ s ∨ ∃ x ∈ s, r x y := by
  simp [reachStep]

theorem reachStep_iterate_subset_succ (a : α) (n : ℕ) :
    (reachStep r)^[n] {a} ⊆ (reachStep r)^[n + 1] {a} := by
  rw [Function.iterate_succ_apply']
  exact subset_reachStep _

theorem reflTransGen_of_mem_reachStep_iterate {a b : α} :
    ∀ n, b ∈ (reachStep r)^[n] {a} → ReflTransGen r a b := by
  intro n hn
  induction n generalizing b with
  | zero =>
    rw [Function.iterate_zero, id_eq, mem_singleton] at hn
    exact hn ▸ .refl
  | succ n ih =>
    rw [Function.iterate_succ_apply', mem_reachStep] at hn
    rcases hn with h | ⟨x, hx, hxy⟩
    · exact ih h
    · exact (ih hx).tail hxy

/-- Nested reachability Finsets stabilize by step `Fintype.card α`. -/
theorem reachStep_card_eq_succ (a : α) :
    (reachStep r)^[Fintype.card α] {a} = (reachStep r)^[Fintype.card α + 1] {a} := by
  classical
  by_contra hne
  have hss :
      ∀ n ≤ Fintype.card α, (reachStep r)^[n] {a} ⊂ (reachStep r)^[n + 1] {a} := by
    intro n hn
    refine (reachStep_iterate_subset_succ a n).ssubset_of_ne ?_
    intro heq
    have stab : ∀ k, (reachStep r)^[n + k] {a} = (reachStep r)^[n] {a} := by
      intro k
      induction k with
      | zero => rfl
      | succ k ih =>
        have hnat : n + (k + 1) = n + k + 1 := by omega
        calc
          (reachStep r)^[n + (k + 1)] {a}
              = reachStep r ((reachStep r)^[n + k] {a}) := by
                rw [hnat, Function.iterate_succ_apply']
            _ = reachStep r ((reachStep r)^[n] {a}) := by rw [ih]
            _ = (reachStep r)^[n + 1] {a} := (Function.iterate_succ_apply' _ _ _).symm
            _ = (reachStep r)^[n] {a} := heq.symm
    have : (reachStep r)^[Fintype.card α] {a} = (reachStep r)^[Fintype.card α + 1] {a} := by
      obtain ⟨k, hk⟩ := Nat.exists_eq_add_of_le hn
      calc
        (reachStep r)^[Fintype.card α] {a}
            = (reachStep r)^[n + k] {a} := by rw [hk]
          _ = (reachStep r)^[n] {a} := stab k
          _ = (reachStep r)^[n + (k + 1)] {a} := (stab (k + 1)).symm
          _ = (reachStep r)^[n + k + 1] {a} := by rw [Nat.add_assoc]
          _ = (reachStep r)^[Fintype.card α + 1] {a} := by rw [hk]
    exact hne this
  have grow :
      ∀ n ≤ Fintype.card α, n + ({a} : Finset α).card ≤ ((reachStep r)^[n] {a}).card := by
    intro n hn
    induction n with
    | zero => simp
    | succ n ih =>
      have hlt : n ≤ Fintype.card α := Nat.le_trans (Nat.le_succ n) hn
      have : ((reachStep r)^[n] {a}).card < ((reachStep r)^[n + 1] {a}).card :=
        card_lt_card (hss n hlt)
      have := ih hlt
      omega
  have := grow (Fintype.card α) le_rfl
  have hcard := card_le_univ ((reachStep r)^[Fintype.card α] {a})
  simp only [card_singleton] at this
  omega

theorem reachStep_card_fixedPoint (a : α) :
    reachStep r ((reachStep r)^[Fintype.card α] {a}) = (reachStep r)^[Fintype.card α] {a} := by
  simpa [Function.iterate_succ_apply'] using (reachStep_card_eq_succ a).symm

theorem mem_singleton_reachStep_iterate (a : α) : ∀ n, a ∈ (reachStep r)^[n] {a} := by
  intro n
  induction n with
  | zero => simp
  | succ n ih => exact reachStep_iterate_subset_succ a n ih

theorem mem_reachStep_iterate_card_of_reflTransGen {a b : α} (h : ReflTransGen r a b) :
    b ∈ (reachStep r)^[Fintype.card α] {a} := by
  induction h with
  | refl =>
    exact mem_singleton_reachStep_iterate a _
  | tail _ hab ih =>
    rw [← reachStep_card_fixedPoint a]
    exact mem_reachStep.mpr <| Or.inr ⟨_, ih, hab⟩

/-- On a finite type, `ReflTransGen` is membership in the saturated reachability set. -/
public theorem reflTransGen_iff_mem_reachStep_iterate (a b : α) :
    ReflTransGen r a b ↔ b ∈ (reachStep r)^[Fintype.card α] {a} :=
  ⟨mem_reachStep_iterate_card_of_reflTransGen,
    fun h => reflTransGen_of_mem_reachStep_iterate _ h⟩

/-- Decidable reflexive-transitive closure on a finite carrier. -/
public instance decidable_reflTransGen (a b : α) : Decidable (ReflTransGen r a b) :=
  decidable_of_iff' _ (reflTransGen_iff_mem_reachStep_iterate a b)

/-- Decidable transitive closure on a finite carrier (`TransGen.head'_iff`). -/
public instance decidable_transGen (a b : α) : Decidable (TransGen r a b) :=
  decidable_of_iff' (∃ c, r a c ∧ ReflTransGen r c b)
    (TransGen.head'_iff (r := r) (a := a) (c := b))

end DecidableTransGen

end Relation

namespace Finite

variable [Finite α]

/--
**Pigeonhole:** an infinite descending chain on a finite type revisits a value,
hence contains a cycle.
-/
public theorem exists_cycle_of_descending_chain (f : ℕ → α) (hf : ∀ n, r (f (n + 1)) (f n)) :
    ∃ x, Relation.TransGen r x x := by
  obtain ⟨i, j, heq, hne⟩ := Function.not_injective_iff.mp (not_injective_infinite_finite f)
  wlog hlt : i < j generalizing i j
  · exact this j i heq.symm hne.symm <| (Nat.lt_or_gt_of_ne hne).resolve_left hlt
  have cycle : Relation.TransGen r (f j) (f i) := Relation.TransGen.of_descending_chain f hf hlt
  exact ⟨f i, heq ▸ cycle⟩

/-- Well-foundedness is equivalent to having no cycles. -/
public theorem wellFounded_iff_not_exists_cycle :
    WellFounded r ↔ ∀ x, ¬Relation.TransGen r x x := by
  refine ⟨fun h x hx => (h.transGen.irrefl).irrefl x hx, fun h => ?_⟩
  rw [wellFounded_iff_isEmpty_descending_chain]
  exact
    ⟨fun ⟨f, hf⟩ =>
      let ⟨x, hx⟩ := exists_cycle_of_descending_chain f hf
      h x hx⟩

/-- `r` is well-founded iff `flip r` is. -/
public theorem wellFounded_flip_iff : WellFounded (flip r) ↔ WellFounded r := by
  simp only [wellFounded_iff_not_exists_cycle]
  exact forall_congr' fun _ => not_congr (Iff.symm Relation.transGen_swap)

end Finite

namespace WellFounded

/-- On a finite carrier, adjoining an acyclic edge preserves well-foundedness. -/
public theorem withEdge [Finite α] {a b : α} (hr : WellFounded r)
    (hpath : ¬Relation.ReflTransGen r b a) : WellFounded (Relation.withEdge a b r) := by
  rw [Finite.wellFounded_iff_not_exists_cycle] at hr ⊢
  exact Relation.acyclic_withEdge hr hpath

end WellFounded
