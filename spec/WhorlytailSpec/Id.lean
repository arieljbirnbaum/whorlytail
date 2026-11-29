module

/-!
# Typed identities

Phantom-tagged identifiers, polymorphic in the carrier `ι`.
Pin `ι := Nat` at the executable edge via `NatUid`.

Named `Uid` (for "unique identifier") to avoid clashing with the prelude identity monad.
-/

/-- Identifier for entities of kind `α`, carried by type `ι`. -/
public structure Uid (α : Type) (ι : Type) where
  val : ι
  deriving DecidableEq, Repr

/-- Default carrier for concrete / extracted programs. -/
public abbrev NatUid (α : Type) :=
  Uid α Nat
