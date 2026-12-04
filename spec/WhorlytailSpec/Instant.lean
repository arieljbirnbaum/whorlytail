module

public import Mathlib.Order.Defs.PartialOrder

/-!
# Instants

Instants are linearly ordered. Cycle boundaries are compared with `≤` and `<`, and two instants
that compare both ways are equal. There is no separate moment quotient.
-/

public section

/-- Instants: a linear order with decidable `≤`. -/
class Instant (τ : Type) extends PartialOrder τ where
  le_total : ∀ a b : τ, a ≤ b ∨ b ≤ a
  [decidableLE : DecidableLE τ]

attribute [instance_reducible, instance] Instant.decidableLE

namespace Instant

variable {τ : Type} [Instant τ]

instance decidableLT : DecidableLT τ := fun _ _ =>
  decidable_of_iff _ lt_iff_le_not_ge.symm

end Instant

end
