module

public import WhorlytailSpec.Cycle
public import WhorlytailSpec.Goal.Basic
public import WhorlytailSpec.Id

/-!
# Domain

The carrier types that tracks, backlogs and plans are built over, bundled so that a single
parameter `D : Domain` stands for all of them. The `Domain.*` abbreviations name the types
built from those carriers: `D.Uid`, `D.Goal`, `D.Cycle`, and `D.Instant` for the carrier `D.τ`.
-/

public section

/-- Carrier types with their structure: identifier carrier `ι` and instants `τ`. -/
structure Domain where
  ι : Type
  τ : Type
  [decidableEq : DecidableEq ι]
  [instant : Instant τ]

attribute [instance] Domain.decidableEq Domain.instant

/-- Unique identifiers over `D`'s identifier carrier. -/
abbrev Domain.Uid (D : Domain) := _root_.Uid D.ι

/-- A goal in a backlog over `D`. -/
abbrev Domain.Goal (_ : Domain) := _root_.Goal

/-- Cycles whose bounds are instants of `D`. -/
abbrev Domain.Cycle (D : Domain) := _root_.Cycle D.τ

/-- The instant carrier of `D` (the same type as `D.τ`). -/
abbrev Domain.Instant (D : Domain) := D.τ

end
