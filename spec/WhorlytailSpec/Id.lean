module

/-!
# Identifiers

Opaque identifiers, polymorphic in the carrier `ι`.
Pin `ι := Nat` at the executable edge via `NatUid`.

Named `Uid` (for "unique identifier") to avoid clashing with the prelude identity monad.
-/

/-- Identifier carried by type `ι`. -/
public structure Uid (ι : Type) where
  val : ι
  deriving DecidableEq, Repr

/-- Default carrier for concrete / extracted programs. -/
public abbrev NatUid :=
  Uid Nat
