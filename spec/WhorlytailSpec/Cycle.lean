module

public import WhorlytailSpec.Instant

public structure Cycle.Payload where
  title : String
  description : String

public structure Cycle (τ : Type) [Instant τ] where
  payload : Cycle.Payload
  startTime : τ
  endTime : τ
  well_formed : startTime < endTime

/-- Where a time sits relative to the half-open cycle interval `[startTime, endTime)`. -/
public inductive Cycle.Relative where
  | before
  | during
  | after
  deriving DecidableEq

public inductive Cycle.Status where
  | future
  | ongoing
  | past
  deriving DecidableEq

variable {τ : Type} [Instant τ]

/-- Classify `time` as before, during, or after the cycle. -/
public def Cycle.relative (cycle : Cycle τ) (time : τ) : Cycle.Relative :=
  if cycle.startTime ≤ time then if cycle.endTime ≤ time then .after else .during else .before

/-- Whether the cycle lies in the future, is ongoing, or is past, as seen at `now`. -/
public def Cycle.status (cycle : Cycle τ) (now : τ) : Cycle.Status :=
  match cycle.relative now with
  | .before => .future
  | .during => .ongoing
  | .after => .past

/-- `time ∈ cycle`: `time` falls within the half-open interval `[startTime, endTime)`. -/
public instance Cycle.instMembership : Membership τ (Cycle τ) where
  mem cycle time := cycle.relative time = .during

public theorem Cycle.mem_iff (cycle : Cycle τ) (time : τ) :
    time ∈ cycle ↔ cycle.startTime ≤ time ∧ time < cycle.endTime := by
  change cycle.relative time = .during ↔ _
  unfold relative
  split_ifs <;> simp_all [not_le]

public instance Cycle.decidableMem (cycle : Cycle τ) (time : τ) : Decidable (time ∈ cycle) := by
  change Decidable (cycle.relative time = .during)
  infer_instance

@[expose]
public def Cycle.Overlaps (cycle : Cycle τ) (other : Cycle τ) : Prop :=
  other.startTime ∈ cycle ∨ cycle.startTime ∈ other

namespace Cycle

scoped infix:50 " overlaps " => Overlaps

end Cycle

open scoped Cycle

public instance Cycle.decidableOverlaps (cycle other : Cycle τ) :
    Decidable (cycle overlaps other) := by
  unfold Overlaps
  infer_instance

/-- Half-open intervals that share a point overlap. -/
public theorem Cycle.overlaps_of_common_point {c₁ c₂ : Cycle τ} {t : τ} (h₁ : t ∈ c₁)
    (h₂ : t ∈ c₂) : c₁ overlaps c₂ := by
  have h₁' := (mem_iff c₁ t).mp h₁
  have h₂' := (mem_iff c₂ t).mp h₂
  cases le_total c₁.startTime c₂.startTime with
  | inl h => exact Or.inl ((mem_iff c₁ c₂.startTime).mpr ⟨h, lt_of_le_of_lt h₂'.1 h₁'.2⟩)
  | inr h => exact Or.inr ((mem_iff c₂ c₁.startTime).mpr ⟨h, lt_of_le_of_lt h₁'.1 h₂'.2⟩)
