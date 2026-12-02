module

public import Mathlib.Algebra.Order.Group.Int
public import Mathlib.Data.Fintype.Fin
public import Mathlib.Order.Nat
public import WhorlytailSpec.Domain

/-!
# Reference domain

A concrete `Domain` for running the spec: natural-number identifiers, integer instants and
natural-number durations, with a three-step calendar (week < month < year).

`after (d, t) = t + d` and `residual (d, t) = t - d`; building the `Time` instance is the proof
that these carriers satisfy every `Time` law the spec assumes.
-/

public section

open OrderDual

instance : Calendar Unit (Fin 3) where

instance : Instant ℤ where
  le_total := Int.le_total

instance : Duration ℕ where

def Reference.after : (ℕ × ℤ) →o ℤ where
  toFun shift := shift.2 + shift.1
  monotone' := fun _ _ hle => by
    have := hle.1
    have := hle.2
    simp only
    omega

def Reference.residual : (ℕᵒᵈ × ℤ) →o ℤ where
  toFun shift := shift.2 - ofDual shift.1
  monotone' := fun earlier later hle => by
    have shorter : ofDual later.1 ≤ ofDual earlier.1 := hle.1
    have := hle.2
    simp only
    omega

instance : Time ℤ ℕ where
  after := Reference.after
  after_strict d t := by
    change (t + (d : ℤ) ≤ t ∧ t ≤ t + (d : ℤ)) ↔ d ≤ 0 ∧ 0 ≤ d
    omega
  residual := Reference.residual
  after_residual d s t := by
    change s + (d : ℤ) ≤ t ↔ s ≤ t - (d : ℤ)
    omega

/-- Calendar kind `Unit`, scales `Fin 3`, uids over `ℕ`, instants `ℤ`, durations `ℕ`. -/
abbrev Reference.domain : Domain where
  κ := Unit
  σ := Fin 3
  ι := ℕ
  τ := ℤ
  δ := ℕ

end
