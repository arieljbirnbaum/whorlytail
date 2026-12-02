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

private theorem dlookup_kreplace_of_ne {a a' : α} (b : β a) (hne : a' ≠ a) :
    ∀ l : List (Sigma β), (List.kreplace a b l).dlookup a' = l.dlookup a'
  | [] => rfl
  | s :: l => by
    by_cases h : a = s.1
    · obtain ⟨a₀, b₀⟩ := s
      simp only at h
      subst h
      rw [List.kreplace,
        List.lookmap_cons_some _ _
          (show (if a = a then some (⟨a, b⟩ : Sigma β) else none) = some ⟨a, b⟩ by simp)]
      rw [List.dlookup_cons_ne _ _ hne, List.dlookup_cons_ne _ _ hne]
    · rw [List.kreplace, List.lookmap_cons_none _ _ (by simp [h])]
      by_cases h' : a' = s.1
      · obtain ⟨a₀, b₀⟩ := s
        simp only at h'
        subst h'
        rw [List.dlookup_cons_eq, List.dlookup_cons_eq]
      · rw [List.dlookup_cons_ne _ _ h', List.dlookup_cons_ne _ _ h']
        exact dlookup_kreplace_of_ne b hne l

private theorem dlookup_kreplace_self {a : α} (b : β a) :
    ∀ l : List (Sigma β), a ∈ l.keys → (List.kreplace a b l).dlookup a = some b
  | [], h => by simp at h
  | s :: l, h => by
    by_cases hs : a = s.1
    · obtain ⟨a₀, b₀⟩ := s
      simp only at hs
      subst hs
      rw [List.kreplace,
        List.lookmap_cons_some _ _
          (show (if a = a then some (⟨a, b⟩ : Sigma β) else none) = some ⟨a, b⟩ by simp)]
      exact List.dlookup_cons_eq _ _ _
    · rw [List.kreplace, List.lookmap_cons_none _ _ (by simp [hs])]
      rw [List.dlookup_cons_ne _ _ hs]
      have : a ∈ l.keys := by simpa [hs] using h
      exact dlookup_kreplace_self b l this

public theorem lookup_replace_self {a : α} {b : β a} {s : Finmap β} (h : a ∈ s) :
    lookup a (replace a b s) = some b := by
  induction s using Finmap.induction_on with
  | _ s =>
    simp only [replace_toFinmap, lookup_toFinmap, AList.lookup, AList.replace]
    exact dlookup_kreplace_self b s.entries h

public theorem lookup_replace_of_ne {a a' : α} {b : β a} {s : Finmap β} (hne : a' ≠ a) :
    lookup a' (replace a b s) = lookup a' s := by
  induction s using Finmap.induction_on with
  | _ s =>
    simp only [replace_toFinmap, lookup_toFinmap, AList.lookup, AList.replace]
    exact dlookup_kreplace_of_ne b hne s.entries

public theorem get_replace_self (a : α) (b : β a) (s : Finmap β) (hmem : a ∈ s.keys)
    (h : a ∈ (replace a b s).keys) : get a (replace a b s) h = b := by
  simp [get, lookup_replace_self (mem_keys.mp hmem)]

public theorem get_replace_of_ne {a a' : α} {b : β a} {s : Finmap β} (hne : a' ≠ a)
    (h : a' ∈ (replace a b s).keys) (h' : a' ∈ s.keys) :
    get a' (replace a b s) h = get a' s h' := by
  simp [get, lookup_replace_of_ne hne]

end Finmap
