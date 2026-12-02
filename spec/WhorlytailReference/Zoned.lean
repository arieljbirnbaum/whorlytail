module

public import WhorlytailReference.Domain

/-!
# Zoned instants

A model of instants written in a time zone, compared by the instant alone: the shape of a
zoned date-time ordered by its instant. Two zoned instants at the same moment in different
zones compare both ways without being equal, so `≤` is a total preorder and not a partial
order. Building the `Instant` and `Time` instances shows that the spec accepts this model.
-/

public section

/-- An instant (seconds since some epoch, say) together with the zone it was written in. -/
structure Zoned where
  utc : ℤ
  zone : String

namespace Zoned

instance : Instant Zoned where
  toPreorder := Preorder.lift Zoned.utc
  le_total a b := Int.le_total a.utc b.utc
  decidableLE a b := inferInstanceAs (Decidable (a.utc ≤ b.utc))

/-- Shifting keeps the zone. -/
def after : (ℕ × Zoned) →o Zoned where
  toFun shift := { utc := shift.2.utc + shift.1, zone := shift.2.zone }
  monotone' := fun earlier later hle => by
    have longer : earlier.1 ≤ later.1 := hle.1
    have later' : earlier.2.utc ≤ later.2.utc := hle.2
    change earlier.2.utc + (earlier.1 : ℤ) ≤ later.2.utc + (later.1 : ℤ)
    omega

def residual : (ℕᵒᵈ × Zoned) →o Zoned where
  toFun shift := { utc := shift.2.utc - OrderDual.ofDual shift.1, zone := shift.2.zone }
  monotone' := fun earlier later hle => by
    have shorter : OrderDual.ofDual later.1 ≤ OrderDual.ofDual earlier.1 := hle.1
    have later' : earlier.2.utc ≤ later.2.utc := hle.2
    change earlier.2.utc - ((OrderDual.ofDual earlier.1 : ℕ) : ℤ) ≤
      later.2.utc - ((OrderDual.ofDual later.1 : ℕ) : ℤ)
    omega

instance : Time Zoned ℕ where
  after := after
  after_strict d t := by
    change (t.utc + (d : ℤ) ≤ t.utc ∧ t.utc ≤ t.utc + (d : ℤ)) ↔ d ≤ 0 ∧ 0 ≤ d
    omega
  residual := residual
  after_residual d s t := by
    change s.utc + (d : ℤ) ≤ t.utc ↔ s.utc ≤ t.utc - (d : ℤ)
    omega

/-- One moment in two zones: equivalent, not equal. -/
theorem same_moment_in_two_zones :
    AntisymmRel (· ≤ ·) (⟨0, "Europe/Berlin"⟩ : Zoned) ⟨0, "UTC"⟩ ∧
      (⟨0, "Europe/Berlin"⟩ : Zoned) ≠ ⟨0, "UTC"⟩ :=
  ⟨⟨le_refl (0 : ℤ), le_refl (0 : ℤ)⟩, by simp⟩

/-- So `≤` on zoned instants is not antisymmetric, and no `LinearOrder` could extend it. -/
theorem not_antisymmetric : ¬∀ a b : Zoned, a ≤ b → b ≤ a → a = b := fun antisymm =>
  have ⟨⟨forward, backward⟩, distinct⟩ := same_moment_in_two_zones
  distinct (antisymm _ _ forward backward)

end Zoned

/-- The reference domain with zoned instants. -/
abbrev Reference.zonedDomain : Domain where
  κ := Unit
  σ := Fin 3
  ι := ℕ
  τ := Zoned
  δ := ℕ

end
