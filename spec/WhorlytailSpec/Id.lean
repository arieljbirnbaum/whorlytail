module

/-!
# Identifiers

Opaque identifiers, polymorphic in the carrier `ι`.

Named `Uid` (for "unique identifier") to avoid clashing with the prelude identity monad.
-/

/-- Identifier carried by type `ι`. -/
public structure Uid (ι : Type) where
  val : ι
  deriving DecidableEq, Repr
