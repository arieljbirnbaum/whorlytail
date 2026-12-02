module

public import Mathlib.Data.Fintype.Inv
public import Mathlib.Data.Fintype.Sets
public import WhorlytailSpec.Calendar
public import WhorlytailSpec.Cycle
public import WhorlytailSpec.Finmap
public import WhorlytailSpec.Id
public import WhorlytailSpec.Time

public structure Track.Payload where
  title : String
  description : String

variable {κ ι : Type} [DecidableEq ι] {σ τ : Type} [Calendar κ σ] [Instant τ]

/-- Total lookup for a key known to be in the finmap. -/
@[expose]
public def lookup (cycles : Finmap fun _ : Uid ι => Cycle τ) (c : cycles.keys) : Cycle τ :=
  Finmap.get ↑c cycles c.property

public structure Track {κ ι : Type} [DecidableEq ι] {σ τ : Type} [Calendar κ σ] [Instant τ] where
  payload : Track.Payload
  scale : σ
  cycles : Finmap fun _ : Uid ι => Cycle τ
  no_overlaps : ∀ {k1 k2 : cycles.keys}, k1 ≠ k2 → ¬(lookup cycles k1).overlaps (lookup cycles k2)

public section

variable {κ ι : Type} [DecidableEq ι] {σ τ : Type} [Calendar κ σ] [Instant τ]
variable {track : Track (κ := κ) (ι := ι) (σ := σ) (τ := τ)}

public def Track.getCycle (c : track.cycles.keys) : Cycle τ :=
  lookup track.cycles c

namespace Track

private theorem overlaps_comm {c₁ c₂ : Cycle τ} : c₁.overlaps c₂ ↔ c₂.overlaps c₁ := by
  simp [Cycle.overlaps, or_comm]

/-- Rephrase `k1 ≠ k2` on embedded keys as inequality of the outer subtypes. -/
private theorem keys_ne_of_embed {s : Finset (Uid ι)} {k1 k2 : s} {mem1 : ↑k1 ∈ track.cycles.keys}
    {mem2 : ↑k2 ∈ track.cycles.keys} (hne : k1 ≠ k2) :
    (⟨↑k1, mem1⟩ : track.cycles.keys) ≠ ⟨↑k2, mem2⟩ := fun heq =>
  hne (Subtype.ext (Subtype.mk.inj heq))

/-- `lookup` after inserting `uid ↦ cycle`, when looking up `uid`. -/
private theorem lookup_insert_self (cycles : Finmap fun _ : Uid ι => Cycle τ) (uid : Uid ι)
    (cycle : Cycle τ) (k : (cycles.insert uid cycle).keys) (hk : ↑k = uid) :
    lookup (cycles.insert uid cycle) k = cycle := by
  rcases k with ⟨id, hid⟩
  change id = uid at hk
  subst hk
  simp [lookup, Finmap.get_insert_self]

/-- `lookup` after inserting `uid ↦ cycle`, when looking up a different key. -/
private theorem lookup_insert_of_ne (cycles : Finmap fun _ : Uid ι => Cycle τ) (uid : Uid ι)
    (cycle : Cycle τ) (k : (cycles.insert uid cycle).keys) (hk : ↑k ≠ uid) :
    lookup (cycles.insert uid cycle) k =
      lookup cycles ⟨↑k, Finmap.mem_keys_of_mem_insert_of_ne k.property hk⟩ := by
  rcases k with ⟨id, hid⟩
  change id ≠ uid at hk
  simp only [lookup]
  exact Finmap.get_insert_of_ne hk _ _

/-- `lookup` after erasing `uid`, for a remaining key. -/
private theorem lookup_erase (cycles : Finmap fun _ : Uid ι => Cycle τ) (uid : Uid ι)
    (k : (cycles.erase uid).keys) :
    lookup (cycles.erase uid) k =
      lookup cycles ⟨↑k, (Finmap.mem_keys_of_mem_erase k.property).2⟩ := by
  rcases k with ⟨id, hid⟩
  have hk : id ≠ uid := (Finmap.mem_keys_of_mem_erase hid).1
  simp only [lookup]
  exact Finmap.get_erase_of_ne hk _ _

/-- Insert a fresh cycle that does not overlap any existing cycle on this track. -/
public def addCycle (uid : Uid ι) (cycle : Cycle τ) (_hfresh : uid ∉ track.cycles.keys)
    (hdisjoint : ∀ k : track.cycles.keys, ¬cycle.overlaps (lookup track.cycles k)) :
    Track (κ := κ) (ι := ι) (σ := σ) (τ := τ)
    where
  payload := track.payload
  scale := track.scale
  cycles := track.cycles.insert uid cycle
  no_overlaps := by
    intro k1 k2 hne
    by_cases h1 : ↑k1 = uid <;> by_cases h2 : ↑k2 = uid
    · exact absurd (Subtype.ext (h1.trans h2.symm)) hne
    · rw [lookup_insert_self _ _ _ k1 h1, lookup_insert_of_ne _ _ _ k2 h2]
      exact hdisjoint _
    · rw [lookup_insert_of_ne _ _ _ k1 h1, lookup_insert_self _ _ _ k2 h2, overlaps_comm]
      exact hdisjoint _
    · rw [lookup_insert_of_ne _ _ _ k1 h1, lookup_insert_of_ne _ _ _ k2 h2]
      exact track.no_overlaps (keys_ne_of_embed hne)

/-- Remove a cycle (keys shrink; the remaining schedule stays non-overlapping). -/
public def removeCycle (uid : Uid ι) (_hmem : uid ∈ track.cycles.keys) :
    Track (κ := κ) (ι := ι) (σ := σ) (τ := τ)
    where
  payload := track.payload
  scale := track.scale
  cycles := track.cycles.erase uid
  no_overlaps := by
    intro k1 k2 hne
    rw [lookup_erase _ _ k1, lookup_erase _ _ k2]
    exact track.no_overlaps (keys_ne_of_embed hne)

/-- Update an existing cycle by applying `f`, given the result does not overlap others. -/
public def updateCycle (uid : Uid ι) (f : Cycle τ → Cycle τ) (hmem : uid ∈ track.cycles.keys)
    (hdisjoint :
      ∀ k : track.cycles.keys,
        ↑k ≠ uid → ¬(f (lookup track.cycles ⟨uid, hmem⟩)).overlaps (lookup track.cycles k)) :
    Track (κ := κ) (ι := ι) (σ := σ) (τ := τ) :=
  let new := f (lookup track.cycles ⟨uid, hmem⟩)
  let track₁ := removeCycle (track := track) uid hmem
  have hfresh : uid ∉ track₁.cycles.keys := by simp [track₁, removeCycle, Finmap.mem_keys]
  have hdisjoint₁ : ∀ k : track₁.cycles.keys, ¬new.overlaps (lookup track₁.cycles k) := by
    intro k
    have hk : ↑k ∈ (track.cycles.erase uid).keys := by simpa [track₁, removeCycle] using k.property
    have ⟨hne, hmem₀⟩ := Finmap.mem_keys_of_mem_erase hk
    have : lookup track₁.cycles k = lookup track.cycles ⟨↑k, hmem₀⟩ := by
      convert lookup_erase track.cycles uid ⟨↑k, hk⟩
      simp [track₁, removeCycle]
    rw [this]
    exact hdisjoint ⟨↑k, hmem₀⟩ hne
  addCycle (track := track₁) uid new hfresh hdisjoint₁

/-! ### `cycleAt` -/

/-- At most one cycle on a track can contain a given instant. -/
public theorem contains_unique (time : τ) {k1 k2 : track.cycles.keys}
    (h1 : (lookup track.cycles k1).contains time) (h2 : (lookup track.cycles k2).contains time) :
    k1 = k2 := by
  by_contra hne
  exact track.no_overlaps hne (Cycle.overlaps_of_common_point h1 h2)

/-- The unique key whose cycle contains `time`, if any. -/
@[expose]
public def cycleAt (track : Track (κ := κ) (ι := ι) (σ := σ) (τ := τ)) (time : τ) :
    Option track.cycles.keys :=
  if hexists : ∃ k : track.cycles.keys, (lookup track.cycles k).contains time then
    some <|
      Fintype.choose (fun k : track.cycles.keys => (lookup track.cycles k).contains time) <|
        let ⟨k, hk⟩ := hexists
        ⟨k, hk, fun _ hk' => contains_unique time hk' hk⟩
  else none

private theorem contains_choose (time : τ)
    (hunique : ∃! k : track.cycles.keys, (lookup track.cycles k).contains time) :
    (lookup track.cycles (Fintype.choose _ hunique)).contains time :=
  Fintype.choose_spec _ hunique

/-- If a cycle contains `time`, it is exactly the key returned by `cycleAt`. -/
public theorem cycleAt_eq_of_contains (time : τ) (k : track.cycles.keys)
    (h : (lookup track.cycles k).contains time) : track.cycleAt time = some k := by
  rw [cycleAt, dite_eq_left_of_eq_true (eq_true ⟨k, h⟩)]
  exact congrArg some (contains_unique time (contains_choose time _) h)

/-- `cycleAt` finds exactly the cycle that contains the instant. -/
public theorem cycleAt_iff_contains (time : τ) (k : track.cycles.keys) :
    track.cycleAt time = some k ↔ (lookup track.cycles k).contains time := by
  refine ⟨fun hat => ?_, cycleAt_eq_of_contains time k⟩
  unfold cycleAt at hat
  split at hat
  · rw [← Option.some.inj hat]
    exact contains_choose time _
  · cases hat

end Track

end
