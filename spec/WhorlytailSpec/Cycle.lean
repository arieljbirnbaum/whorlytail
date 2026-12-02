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

public inductive Cycle.Status where
  | future
  | ongoing
  | past
  deriving DecidableEq

public def Cycle.status {τ : Type} [Instant τ] {now : τ} (cycle : Cycle τ) : Cycle.Status :=
  if cycle.startTime ≤ now then if cycle.endTime ≤ now then .past else .ongoing else .future

@[expose]
public def Cycle.contains {τ : Type} [Instant τ] (cycle : Cycle τ) (time : τ) : Prop :=
  cycle.startTime ≤ time ∧ time < cycle.endTime

public instance Cycle.decidableContains {τ : Type} [Instant τ] (cycle : Cycle τ) (time : τ) :
    Decidable (cycle.contains time) :=
  inferInstanceAs <| Decidable (cycle.startTime ≤ time ∧ time < cycle.endTime)

@[expose]
public def Cycle.overlaps {τ : Type} [Instant τ] (cycle : Cycle τ) (other : Cycle τ) : Prop :=
  cycle.contains other.startTime ∨ other.contains cycle.startTime

public instance Cycle.decidableOverlaps {τ : Type} [Instant τ] (cycle other : Cycle τ) :
    Decidable (cycle.overlaps other) :=
  inferInstanceAs <| Decidable (cycle.contains other.startTime ∨ other.contains cycle.startTime)

/-- Half-open intervals that share a point overlap. -/
public theorem Cycle.overlaps_of_common_point {τ : Type} [Instant τ] {c₁ c₂ : Cycle τ} {t : τ}
    (h₁ : c₁.contains t) (h₂ : c₂.contains t) : c₁.overlaps c₂ := by
  cases le_total c₁.startTime c₂.startTime with
  | inl h =>
    exact Or.inl ⟨h, lt_of_le_of_lt h₂.1 h₁.2⟩
  | inr h =>
    exact Or.inr ⟨h, lt_of_le_of_lt h₁.1 h₂.2⟩
