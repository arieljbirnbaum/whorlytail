module

public import Mathlib.Algebra.Order.Group.Int
public import WhorlytailSpec.Domain

/-!
# Reference domain

A concrete `Domain` for running the spec: natural-number identifiers and integer instants.
-/

public section

instance : Instant ℤ where
  le_total := Int.le_total

/-- Uids over `ℕ`, instants `ℤ`. -/
abbrev Reference.domain : Domain where
  ι := ℕ
  τ := ℤ

end
