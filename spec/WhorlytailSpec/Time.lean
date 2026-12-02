module

public import Mathlib.Order.Antisymmetrization
public import Mathlib.Order.GaloisConnection.Defs
public import Mathlib.Order.Hom.Basic
public import WhorlytailSpec.Instant

public section

open OrderDual

class Duration (δ : Type) extends Preorder δ, OrderBot δ where
  [decidableLE : DecidableLE δ]

attribute [instance_reducible, instance] Duration.decidableLE

instance Duration.setoid (δ) [Duration δ] : Setoid δ :=
  AntisymmRel.setoid δ (· ≤ ·)

/--
Time structure: `after` shifts an instant by a duration (monotone in both). Shifting by a
duration equivalent to `⊥` is exactly the shifts that land on an equivalent instant.
`residual` is the right adjoint of `after (d, ·)` in the time argument
(`after (d, s) ≤ t ↔ s ≤ residual (d, t)`), antitone in `d`.
-/
class Time (τ δ : Type) [Instant τ] [Duration δ] where
  after : (δ × τ) →o τ
  after_strict : ∀ d t, AntisymmRel (· ≤ ·) (after (d, t)) t ↔ d ≈ ⊥
  residual : (δᵒᵈ × τ) →o τ
  after_residual : ∀ d, GaloisConnection (fun s => after (d, s)) (fun t => residual (toDual d, t))

namespace Time

scoped infix:50 " after " => fun d t => Time.after (d, t)

scoped infix:50 " residual " => fun d t => Time.residual (toDual d, t)

variable {τ δ : Type} [Instant τ] [Duration δ] [Time τ δ]

/-- `after (d, ·)` on moments: equivalent instants shift to equivalent instants. -/
def afterMoment (d : δ) : Moment τ →o Moment τ :=
  (Time.after.comp ((OrderHom.const τ d).prod OrderHom.id)).antisymmetrization

/-- `residual (d, ·)` on moments. -/
def residualMoment (d : δ) : Moment τ →o Moment τ :=
  (Time.residual.comp ((OrderHom.const τ (toDual d)).prod OrderHom.id)).antisymmetrization

theorem afterMoment_moment (d : δ) (t : τ) :
    afterMoment d (Instant.moment t) = Instant.moment (Time.after (d, t)) :=
  OrderHom.antisymmetrization_apply_mk _ t

theorem residualMoment_moment (d : δ) (t : τ) :
    residualMoment d (Instant.moment t) = Instant.moment (Time.residual (toDual d, t)) :=
  OrderHom.antisymmetrization_apply_mk _ t

/-- The Galois connection between `after` and `residual` carries over to moments. -/
theorem afterMoment_residualMoment (d : δ) :
    GaloisConnection (afterMoment (τ := τ) d) (residualMoment d) := by
  intro s t
  induction s using Quotient.inductionOn
  induction t using Quotient.inductionOn
  rename_i s t
  change afterMoment d (Instant.moment s) ≤ Instant.moment t ↔
    Instant.moment s ≤ residualMoment d (Instant.moment t)
  rw [afterMoment_moment, residualMoment_moment, Instant.moment_le_moment,
    Instant.moment_le_moment]
  exact Time.after_residual d s t

end Time

end
