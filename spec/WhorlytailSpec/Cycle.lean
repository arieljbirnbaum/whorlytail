module

public import WhorlytailSpec.Instant

public section

structure Cycle.Payload where
  title : String
  description : String

structure Cycle (τ : Type) [Instant τ] where
  payload : Cycle.Payload
  startTime : τ
  endTime : τ
  well_formed : startTime < endTime

/-- Where a time sits relative to the half-open cycle interval `[startTime, endTime)`. -/
inductive Cycle.Relative where
  | before
  | during
  | after
  deriving DecidableEq

inductive Cycle.Status where
  | future
  | ongoing
  | past
  deriving DecidableEq

variable {τ : Type} [Instant τ]

/-- Classify `time` as before, during, or after the cycle. -/
def Cycle.relative (cycle : Cycle τ) (time : τ) : Cycle.Relative :=
  if cycle.startTime ≤ time then if cycle.endTime ≤ time then .after else .during else .before

/-- Whether the cycle lies in the future, is ongoing, or is past, as seen at `now`. -/
def Cycle.status (cycle : Cycle τ) (now : τ) : Cycle.Status :=
  match cycle.relative now with
  | .before => .future
  | .during => .ongoing
  | .after => .past

/-- `time ∈ cycle`: `time` falls within the half-open interval `[startTime, endTime)`. -/
instance Cycle.instMembership : Membership τ (Cycle τ) where
  mem cycle time := cycle.relative time = .during

theorem Cycle.mem_iff (cycle : Cycle τ) (time : τ) :
    time ∈ cycle ↔ cycle.startTime ≤ time ∧ time < cycle.endTime := by
  change cycle.relative time = .during ↔ _
  unfold relative
  split_ifs <;> grind [Instant.not_le_iff_lt, lt_iff_le_not_ge]

instance Cycle.decidableMem (cycle : Cycle τ) (time : τ) : Decidable (time ∈ cycle) := by
  change Decidable (cycle.relative time = .during)
  infer_instance

@[expose]
def Cycle.Overlaps (cycle : Cycle τ) (other : Cycle τ) : Prop :=
  other.startTime ∈ cycle ∨ cycle.startTime ∈ other

namespace Cycle

scoped infix:50 " overlaps " => Overlaps

end Cycle

open scoped Cycle

instance Cycle.decidableOverlaps (cycle other : Cycle τ) :
    Decidable (cycle overlaps other) := by
  unfold Overlaps
  infer_instance

/-- Half-open intervals that share a point overlap. -/
theorem Cycle.overlaps_of_common_point {c₁ c₂ : Cycle τ} {t : τ} (h₁ : t ∈ c₁)
    (h₂ : t ∈ c₂) : c₁ overlaps c₂ := by
  have h₁' := (mem_iff c₁ t).mp h₁
  have h₂' := (mem_iff c₂ t).mp h₂
  cases Instant.le_total c₁.startTime c₂.startTime with
  | inl h => exact Or.inl ((mem_iff c₁ c₂.startTime).mpr ⟨h, lt_of_le_of_lt h₂'.1 h₁'.2⟩)
  | inr h => exact Or.inr ((mem_iff c₂ c₁.startTime).mpr ⟨h, lt_of_le_of_lt h₁'.1 h₂'.2⟩)

end
