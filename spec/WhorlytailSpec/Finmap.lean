module

public import Mathlib.Data.Finmap

/-!
# Finmap helpers

Total lookup when the key is known to be present, plus insert/erase lemmas.
-/

namespace Finmap

variable {α : Type*} {β : α → Type*} [DecidableEq α]

/-- The value at `a`, given `a ∈ s.keys`. -/
@[expose]
public def get (a : α) (s : Finmap β) (h : a ∈ s.keys) : β a :=
  (s.lookup a).get <| lookup_isSome.mpr (mem_keys.mp h)

@[simp]
public theorem get_insert_self (a : α) (b : β a) (s : Finmap β)
    (h : a ∈ (insert a b s).keys := by simp [mem_keys, mem_insert]) :
    get a (insert a b s) h = b := by
  simp [get, lookup_insert]

public theorem get_insert_of_ne {a a' : α} {b : β a} {s : Finmap β} (hne : a' ≠ a)
    (h : a' ∈ (insert a b s).keys) (h' : a' ∈ s.keys) :
    get a' (insert a b s) h = get a' s h' := by
  simp [get, lookup_insert_of_ne _ hne]

public theorem mem_keys_of_mem_insert_of_ne {a a' : α} {b : β a} {s : Finmap β}
    (h : a' ∈ (insert a b s).keys) (hne : a' ≠ a) : a' ∈ s.keys := by
  have : a' ∈ insert a b s := mem_keys.mp h
  rw [mem_insert] at this
  exact mem_keys.mpr (this.resolve_left hne)

public theorem mem_keys_of_mem_erase {a a' : α} {s : Finmap β}
    (h : a' ∈ (erase a s).keys) : a' ≠ a ∧ a' ∈ s.keys := by
  have := mem_erase.mp (mem_keys.mp h)
  exact ⟨this.1, mem_keys.mpr this.2⟩

public theorem get_erase_of_ne {a a' : α} {s : Finmap β} (hne : a' ≠ a)
    (h : a' ∈ (erase a s).keys) (h' : a' ∈ s.keys) :
    get a' (erase a s) h = get a' s h' := by
  simp [get, lookup_erase_ne hne]

end Finmap
