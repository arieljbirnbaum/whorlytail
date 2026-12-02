module

public import Mathlib.Data.Fintype.Defs
public import Mathlib.Order.Defs.LinearOrder

public section

/--
Calendar scales: a finite linearly ordered carrier `σ`, indexed by calendar kind `κ`
(e.g. ISO weeks vs fiscal periods). `σ` is an `outParam`: each calendar kind determines its
scale carrier.

**Ordering convention.** A larger scale is a longer cadence (coarser unit):
`year > month > week`. Equal scales are allowed (duplicate cadences).
-/
class Calendar (κ : Type) (σ : outParam Type) where
  [fintype : Fintype σ]
  [linearOrder : LinearOrder σ]

attribute [instance_reducible, instance] Calendar.fintype Calendar.linearOrder

end
