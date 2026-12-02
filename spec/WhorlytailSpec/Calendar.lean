module

public import Mathlib.Data.Fintype.Defs
public import Mathlib.Order.Defs.LinearOrder

/--
Calendar scales: a finite linearly ordered carrier `σ`, indexed by calendar kind `κ`
(e.g. ISO weeks vs fiscal periods).
-/
public class Calendar (κ : Type) (σ : Type) where
  [fintype : Fintype σ]
  [linearOrder : LinearOrder σ]

attribute [instance_reducible, instance] Calendar.fintype Calendar.linearOrder
