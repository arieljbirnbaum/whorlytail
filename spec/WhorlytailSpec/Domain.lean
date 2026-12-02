module

public import WhorlytailSpec.Calendar
public import WhorlytailSpec.Time

/-!
# Domain

The carrier types that tracks, backlogs and plans are built over, bundled so that a single
parameter `D : Domain` stands for all of them.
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

end
