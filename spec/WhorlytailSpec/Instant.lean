module

public import Mathlib.Order.Antisymmetrization
public import Mathlib.Order.Defs.LinearOrder
public import Mathlib.Order.Lattice

/--
Instants are linearly ordered (total, decidable `≤`).
Meets are `min` / `⊓` via the `LinearOrder` lattice instance (needed for schedule `finishBy`).
-/
public class Instant (τ : Type) extends LinearOrder τ

public instance Instant.setoid (τ) [Instant τ] : Setoid τ :=
  AntisymmRel.setoid τ (· ≤ ·)
