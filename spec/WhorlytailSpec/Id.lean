module

/-!
# Identifiers

Opaque identifiers, polymorphic in the carrier `ι`.

Named `Uid` (for "unique identifier") to avoid clashing with the prelude identity monad.
-/

public section

/-- Identifier carried by type `ι`. -/
structure Uid (ι : Type) where
  val : ι
  deriving DecidableEq, Repr

end
