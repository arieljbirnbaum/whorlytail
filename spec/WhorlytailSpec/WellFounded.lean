module

public import Mathlib.Data.Fintype.EquivFin
public import Mathlib.Logic.Relation
public import Mathlib.Order.WellFounded

/-!
# Well-foundedness on finite types

On a finite carrier, an infinite descending chain is the same as a cycle
(`Relation.TransGen r x x`). Consequently a relation is well-founded iff it is
acyclic, and therefore iff its opposite is well-founded.
-/

variable {α : Type*} {r : α → α → Prop}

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
