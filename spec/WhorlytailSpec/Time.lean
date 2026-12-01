module

public import Mathlib.Order.Antisymmetrization

open OrderDual

public class Instant (τ : Type) extends Preorder τ where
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

public class Time (τ δ : Type) [Instant τ] [Duration δ] where
  after : (δ × τ) →o τ
  after_strict : ∀ d t, after (d, t) ≈ t ↔ d ≈ ⊥
  before : (δᵒᵈ × τ) →o τ
  before_strict : ∀ d t, before (toDual d, t) ≈ t ↔ d ≈ ⊥

infix:50 " after " => Time.after

infix:50 " before " => Time.before
