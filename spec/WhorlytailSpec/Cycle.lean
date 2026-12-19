module

public import WhorlytailSpec.Instant

public section

structure Cycle (τ : Type) [Instant τ] where
  startTime : τ
  endTime : τ
  well_formed : startTime < endTime

variable {τ : Type} [Instant τ]

/-- `time ∈ cycle`: `time` falls within the half-open interval `[startTime, endTime)`. -/
instance Cycle.instMembership : Membership τ (Cycle τ) where
  mem cycle time := cycle.startTime ≤ time ∧ time < cycle.endTime

theorem Cycle.mem_iff (cycle : Cycle τ) (time : τ) :
    time ∈ cycle ↔ cycle.startTime ≤ time ∧ time < cycle.endTime :=
  Iff.rfl

instance Cycle.decidableMem (cycle : Cycle τ) (time : τ) : Decidable (time ∈ cycle) := by
  unfold Membership.mem instMembership
  infer_instance

@[expose]
def Cycle.Overlaps (cycle : Cycle τ) (other : Cycle τ) : Prop :=
  other.startTime ∈ cycle ∨ cycle.startTime ∈ other

namespace Cycle

scoped infix:50 " overlaps " => Overlaps

end Cycle

open scoped Cycle

instance Cycle.decidableOverlaps (cycle other : Cycle τ) : Decidable (cycle overlaps other) := by
  unfold Overlaps
  infer_instance

/-- Overlap is symmetric. -/
theorem Cycle.overlaps_comm {c₁ c₂ : Cycle τ} : c₁ overlaps c₂ ↔ c₂ overlaps c₁ := by
  simp [Overlaps, or_comm]

/-- Half-open intervals that share a point overlap. -/
theorem Cycle.overlaps_of_common_point {c₁ c₂ : Cycle τ} {t : τ} (h₁ : t ∈ c₁) (h₂ : t ∈ c₂) :
    c₁ overlaps c₂ := by
  have h₁' := (mem_iff c₁ t).mp h₁
  have h₂' := (mem_iff c₂ t).mp h₂
  cases Instant.le_total c₁.startTime c₂.startTime with
  | inl h => exact Or.inl ((mem_iff c₁ c₂.startTime).mpr ⟨h, lt_of_le_of_lt h₂'.1 h₁'.2⟩)
  | inr h => exact Or.inr ((mem_iff c₂ c₁.startTime).mpr ⟨h, lt_of_le_of_lt h₁'.1 h₂'.2⟩)

end
