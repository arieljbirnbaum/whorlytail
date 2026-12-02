module

public import Mathlib.Data.Finset.Card
public import Mathlib.Data.Finset.Union
public import Mathlib.Data.Fintype.EquivFin
public import Mathlib.Logic.Relation
public import Mathlib.Order.WellFounded

/-!
# Decidable transitive closure

On a finite carrier with decidable `r`, `ReflTransGen r` and `TransGen r` are decidable
(forward-reachability fixpoint / `TransGen.head'_iff`).
-/

public section

variable {α : Type*} {r : α → α → Prop}

namespace Relation

open Finset

/-- One step of forward reachability: add all `r`-successors. -/
def reachStep (r : α → α → Prop) [DecidableRel r] [DecidableEq α] [Fintype α]
    (s : Finset α) : Finset α :=
  s ∪ s.biUnion fun x => univ.filter fun y => r x y

section DecidableTransGen

variable [Fintype α] [DecidableEq α] [DecidableRel r]

private theorem subset_reachStep (s : Finset α) : s ⊆ reachStep r s :=
  subset_union_left

private theorem mem_reachStep {s : Finset α} {y : α} :
    y ∈ reachStep r s ↔ y ∈ s ∨ ∃ x ∈ s, r x y := by
  simp [reachStep]

private theorem reachStep_iterate_subset_succ (a : α) (n : ℕ) :
    (reachStep r)^[n] {a} ⊆ (reachStep r)^[n + 1] {a} := by
  rw [Function.iterate_succ_apply']
  exact subset_reachStep _

private theorem reflTransGen_of_mem_reachStep_iterate {a b : α} :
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
private theorem reachStep_card_eq_succ (a : α) :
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

private theorem reachStep_card_fixedPoint (a : α) :
    reachStep r ((reachStep r)^[Fintype.card α] {a}) = (reachStep r)^[Fintype.card α] {a} := by
  simpa [Function.iterate_succ_apply'] using (reachStep_card_eq_succ a).symm

private theorem mem_singleton_reachStep_iterate (a : α) : ∀ n, a ∈ (reachStep r)^[n] {a} := by
  intro n
  induction n with
  | zero => simp
  | succ n ih => exact reachStep_iterate_subset_succ a n ih

private theorem mem_reachStep_iterate_card_of_reflTransGen {a b : α} (h : ReflTransGen r a b) :
    b ∈ (reachStep r)^[Fintype.card α] {a} := by
  induction h with
  | refl =>
    exact mem_singleton_reachStep_iterate a _
  | tail _ hab ih =>
    rw [← reachStep_card_fixedPoint a]
    exact mem_reachStep.mpr <| Or.inr ⟨_, ih, hab⟩

/-- On a finite type, `ReflTransGen` is membership in the saturated reachability set. -/
theorem reflTransGen_iff_mem_reachStep_iterate (a b : α) :
    ReflTransGen r a b ↔ b ∈ (reachStep r)^[Fintype.card α] {a} :=
  ⟨mem_reachStep_iterate_card_of_reflTransGen,
    fun h => reflTransGen_of_mem_reachStep_iterate _ h⟩

/-- Decidable reflexive-transitive closure on a finite carrier. -/
instance decidable_reflTransGen (a b : α) : Decidable (ReflTransGen r a b) :=
  decidable_of_iff' _ (reflTransGen_iff_mem_reachStep_iterate a b)

/-- Decidable transitive closure on a finite carrier (`TransGen.head'_iff`). -/
instance decidable_transGen (a b : α) : Decidable (TransGen r a b) :=
  decidable_of_iff' (∃ c, r a c ∧ ReflTransGen r c b)
    (TransGen.head'_iff (r := r) (a := a) (c := b))

end DecidableTransGen

end Relation

end
