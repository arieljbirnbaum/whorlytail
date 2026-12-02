module

public import Mathlib.Data.Fintype.Defs
public import Mathlib.Order.Defs.LinearOrder

/--
Calendar scales: a finite linearly ordered carrier `σ`, indexed by calendar kind `κ`
(e.g. ISO weeks vs fiscal periods).

**Ordering convention.** A larger scale is a longer cadence (coarser unit):
`year > month > week`. Equal scales are allowed (duplicate cadences).
-/
public class Calendar (κ : Type) (σ : Type) where
  [fintype : Fintype σ]
  [linearOrder : LinearOrder σ]

attribute [instance_reducible, instance] Calendar.fintype Calendar.linearOrder
