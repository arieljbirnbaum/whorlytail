module

public import WhorlytailSpec.Time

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

/-- Classify `time` as before, during, or after the cycle. -/
public def Cycle.relative {τ : Type} [Instant τ] (cycle : Cycle τ) (time : τ) : Cycle.Relative :=
  if cycle.startTime ≤ time then if cycle.endTime ≤ time then .after else .during else .before

public inductive Cycle.Status where
  | future
  | ongoing
  | past
  deriving DecidableEq

public def Cycle.status {τ : Type} [Instant τ] {now : τ} (cycle : Cycle τ) : Cycle.Status :=
  match cycle.relative now with
  | .before => .future
  | .during => .ongoing
  | .after => .past

@[expose]
public def Cycle.contains {τ : Type} [Instant τ] (cycle : Cycle τ) (time : τ) : Prop :=
  cycle.relative time = .during

public theorem Cycle.contains_iff {τ : Type} [Instant τ] (cycle : Cycle τ) (time : τ) :
    cycle.contains time ↔ cycle.startTime ≤ time ∧ time < cycle.endTime := by
  cases hs : decide (cycle.startTime ≤ time) with
  | false =>
    have hs : ¬cycle.startTime ≤ time := of_decide_eq_false hs
    simp [contains, relative, hs]
  | true =>
    have hs : cycle.startTime ≤ time := of_decide_eq_true hs
    cases he : decide (cycle.endTime ≤ time) with
    | false =>
      have he : ¬cycle.endTime ≤ time := of_decide_eq_false he
      simp [contains, relative, hs, he, lt_of_not_ge]
    | true =>
      have he : cycle.endTime ≤ time := of_decide_eq_true he
      simp [contains, relative, hs, he]

public instance Cycle.decidableContains {τ : Type} [Instant τ] (cycle : Cycle τ) (time : τ) :
    Decidable (cycle.contains time) :=
  inferInstanceAs <| Decidable (cycle.relative time = .during)

@[expose]
public def Cycle.overlaps {τ : Type} [Instant τ] (cycle : Cycle τ) (other : Cycle τ) : Prop :=
  cycle.contains other.startTime ∨ other.contains cycle.startTime

public instance Cycle.decidableOverlaps {τ : Type} [Instant τ] (cycle other : Cycle τ) :
    Decidable (cycle.overlaps other) :=
  inferInstanceAs <| Decidable (cycle.contains other.startTime ∨ other.contains cycle.startTime)

/-- Half-open intervals that share a point overlap. -/
public theorem Cycle.overlaps_of_common_point {τ : Type} [Instant τ] {c₁ c₂ : Cycle τ} {t : τ}
    (h₁ : c₁.contains t) (h₂ : c₂.contains t) : c₁.overlaps c₂ := by
  have h₁' := (contains_iff c₁ t).mp h₁
  have h₂' := (contains_iff c₂ t).mp h₂
  cases le_total c₁.startTime c₂.startTime with
  | inl h => exact Or.inl ((contains_iff c₁ c₂.startTime).mpr ⟨h, lt_of_le_of_lt h₂'.1 h₁'.2⟩)
  | inr h => exact Or.inr ((contains_iff c₂ c₁.startTime).mpr ⟨h, lt_of_le_of_lt h₁'.1 h₂'.2⟩)
