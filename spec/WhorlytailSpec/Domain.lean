module

public import WhorlytailSpec.Calendar
public import WhorlytailSpec.Cycle
public import WhorlytailSpec.Goal.Basic
public import WhorlytailSpec.Id
public import WhorlytailSpec.Time

/-!
# Domain

The carrier types that tracks, backlogs and plans are built over, bundled so that a single
parameter `D : Domain` stands for all of them. The `Domain.*` abbreviations name the types
built from those carriers: `D.Uid`, `D.Goal`, `D.Cycle`, and the more readable aliases
`D.Instant`, `D.Duration`, and `D.Scale` for the carriers `D.τ`, `D.δ`, and `D.σ`.
-/

public section

/--
Carrier types with their structure: calendar kind `κ` with scale carrier `σ`, identifier
carrier `ι`, instants `τ`, and durations `δ`.
-/
structure Domain where
  κ : Type
  σ : Type
  ι : Type
  τ : Type
  δ : Type
  [calendar : Calendar κ σ]
  [decidableEq : DecidableEq ι]
  [instant : Instant τ]
  [duration : Duration δ]
  [time : Time τ δ]

attribute [instance] Domain.calendar Domain.decidableEq Domain.instant Domain.duration Domain.time

/-- Unique identifiers over `D`'s identifier carrier. -/
abbrev Domain.Uid (D : Domain) := _root_.Uid D.ι

/-- Goals whose due dates and estimates are drawn from `D`. -/
abbrev Domain.Goal (D : Domain) := _root_.Goal D.τ D.δ

/-- Cycles whose bounds are instants of `D`. -/
abbrev Domain.Cycle (D : Domain) := _root_.Cycle D.τ

/-- The instant carrier of `D` (the same type as `D.τ`). -/
abbrev Domain.Instant (D : Domain) := D.τ

/-- The duration carrier of `D` (the same type as `D.δ`). -/
abbrev Domain.Duration (D : Domain) := D.δ

/-- The calendar scale carrier of `D` (the same type as `D.σ`). -/
abbrev Domain.Scale (D : Domain) := D.σ

end
