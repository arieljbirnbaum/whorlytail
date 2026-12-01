module

public import Mathlib.Order.Antisymmetrization
public import Mathlib.Order.GaloisConnection.Defs
public import Mathlib.Order.Hom.Basic
public import Mathlib.Order.Lattice

open OrderDual

/-- Instants form a semilattice under `⊓` (finite meets; needed for schedule `finishBy`). -/
public class Instant (τ : Type) extends SemilatticeInf τ where
  [decidableEq : DecidableEq τ]
  [decidableLE : DecidableLE τ]

attribute [instance_reducible, instance] Instant.decidableEq Instant.decidableLE

public instance Instant.setoid (τ) [Instant τ] : Setoid τ :=
  AntisymmRel.setoid τ (· ≤ ·)

public class Duration (δ : Type) extends Preorder δ, OrderBot δ where
  [decidableEq : DecidableEq δ]
  [decidableLE : DecidableLE δ]

attribute [instance_reducible, instance] Duration.decidableEq Duration.decidableLE

public instance Duration.setoid (δ) [Duration δ] : Setoid δ :=
  AntisymmRel.setoid δ (· ≤ ·)

/--
Time structure: `after` shifts an instant by a duration (monotone in both).
`residual` is the right adjoint of `after (d, ·)` in the time argument
(`after (d, s) ≤ t ↔ s ≤ residual (d, t)`), antitone in `d`.
-/
public class Time (τ δ : Type) [Instant τ] [Duration δ] where
  after : (δ × τ) →o τ
  after_strict : ∀ d t, after (d, t) ≈ t ↔ d ≈ ⊥
  residual : (δᵒᵈ × τ) →o τ
  after_residual : ∀ d, GaloisConnection (fun s => after (d, s)) (fun t => residual (toDual d, t))

infix:50 " after " => fun d t => Time.after (d, t)

infix:50 " residual " => fun d t => Time.residual (toDual d, t)
