module

public import Mathlib.Order.Antisymmetrization

/-!
# Instants

Instants are totally preordered, and nothing in the spec compares them with `=`. Two instants
that compare both ways (`AntisymmRel (· ≤ ·)`) are the same moment without being equal: one
moment written in two time zones, say. Where the spec needs meets (the derived schedule), it
works with `Moment τ`, the instants up to that equivalence, which are linearly ordered.
-/

public section

/-- Instants: a total preorder with decidable `≤`. -/
class Instant (τ : Type) extends Preorder τ where
  le_total : ∀ a b : τ, a ≤ b ∨ b ≤ a
  [decidableLE : DecidableLE τ]

attribute [instance_reducible, instance] Instant.decidableLE

namespace Instant

variable {τ : Type} [Instant τ]

instance total : @Std.Total τ (· ≤ ·) :=
  ⟨Instant.le_total⟩

instance decidableLT : DecidableLT τ := fun _ _ =>
  decidable_of_iff _ lt_iff_le_not_ge.symm

theorem lt_of_not_ge {a b : τ} (h : ¬b ≤ a) : a < b :=
  lt_iff_le_not_ge.mpr ⟨(le_total a b).resolve_right h, h⟩

theorem not_le_iff_lt {a b : τ} : ¬b ≤ a ↔ a < b :=
  ⟨lt_of_not_ge, fun h => (lt_iff_le_not_ge.mp h).2⟩

end Instant

/-- An instant up to equivalence. Moments are linearly ordered. -/
abbrev Moment (τ : Type) [Instant τ] :=
  Antisymmetrization τ (· ≤ ·)

/-- The moment an instant stands for. -/
abbrev Instant.moment {τ : Type} [Instant τ] (t : τ) : Moment τ :=
  toAntisymmetrization (· ≤ ·) t

theorem Instant.moment_le_moment {τ : Type} [Instant τ] {a b : τ} :
    Instant.moment a ≤ Instant.moment b ↔ a ≤ b :=
  toAntisymmetrization_le_toAntisymmetrization_iff

theorem Instant.moment_lt_moment {τ : Type} [Instant τ] {a b : τ} :
    Instant.moment a < Instant.moment b ↔ a < b :=
  toAntisymmetrization_lt_toAntisymmetrization_iff

end
