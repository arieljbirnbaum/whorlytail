module

public import Mathlib.Order.Defs.LinearOrder

public section

/--
Instants are linearly ordered (total, decidable `≤`).
Meets are `min` / `⊓` via the `LinearOrder` lattice instance (needed for schedule `finishBy`).
-/
class Instant (τ : Type) extends LinearOrder τ

end
