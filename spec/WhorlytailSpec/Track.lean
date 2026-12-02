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

public structure Track {κ ι : Type} [DecidableEq ι] {σ τ : Type} [Calendar κ σ] [Instant τ] where
  payload : Track.Payload
  scale : σ
  cycles : Finmap fun _ : Uid ι => Cycle τ
  no_overlaps : ∀ {k1 k2 : cycles.keys}, k1 ≠ k2 → ¬(cycles.get k1).overlaps (cycles.get k2)

public section

variable {κ ι : Type} [DecidableEq ι] {σ τ : Type} [Calendar κ σ] [Instant τ]
variable {track : Track (κ := κ) (ι := ι) (σ := σ) (τ := τ)}

namespace Track

private theorem overlaps_comm {c₁ c₂ : Cycle τ} : c₁.overlaps c₂ ↔ c₂.overlaps c₁ := by
  simp [Cycle.overlaps, or_comm]

/-- Rephrase `k1 ≠ k2` on embedded keys as inequality of the outer subtypes. -/
private theorem keys_ne_of_embed {s : Finset (Uid ι)} {k1 k2 : s} {mem1 : ↑k1 ∈ track.cycles.keys}
    {mem2 : ↑k2 ∈ track.cycles.keys} (hne : k1 ≠ k2) :
    (⟨↑k1, mem1⟩ : track.cycles.keys) ≠ ⟨↑k2, mem2⟩ := fun heq =>
  hne (Subtype.ext (Subtype.mk.inj heq))

/-- Insert a fresh cycle that does not overlap any existing cycle on this track. -/
public def addCycle (uid : Uid ι) (cycle : Cycle τ) (_hfresh : uid ∉ track.cycles.keys)
    (hdisjoint : ∀ k : track.cycles.keys, ¬cycle.overlaps (track.cycles.get k)) :
    Track (κ := κ) (ι := ι) (σ := σ) (τ := τ)
    where
  payload := track.payload
  scale := track.scale
  cycles := track.cycles.insert uid cycle
  no_overlaps := by
    intro k1 k2 hne
    by_cases h1 : ↑k1 = uid <;> by_cases h2 : ↑k2 = uid
    · exact absurd (Subtype.ext (h1.trans h2.symm)) hne
    · obtain ⟨id, _⟩ := k1
      change id = uid at h1
      subst h1
      rw [Finmap.get_insert_self, Finmap.get_insert_of_ne k2 h2]
      exact hdisjoint _
    · obtain ⟨id, _⟩ := k2
      change id = uid at h2
      subst h2
      rw [Finmap.get_insert_of_ne k1 h1, Finmap.get_insert_self, overlaps_comm]
      exact hdisjoint _
    · rw [Finmap.get_insert_of_ne k1 h1, Finmap.get_insert_of_ne k2 h2]
      exact track.no_overlaps (keys_ne_of_embed hne)

/-- Remove a cycle (keys shrink; the remaining schedule stays non-overlapping). -/
public def removeCycle (target : track.cycles.keys) : Track (κ := κ) (ι := ι) (σ := σ) (τ := τ)
    where
  payload := track.payload
  scale := track.scale
  cycles := track.cycles.erase target.val
  no_overlaps := by
    intro k1 k2 hne
    rw [Finmap.get_erase k1, Finmap.get_erase k2]
    exact track.no_overlaps (keys_ne_of_embed hne)

/-- Update an existing cycle by applying `f`, given the result does not overlap others. -/
public def updateCycle (target : track.cycles.keys) (f : Cycle τ → Cycle τ)
    (hdisjoint :
      ∀ k : track.cycles.keys,
        k ≠ target → ¬(f (track.cycles.get target)).overlaps (track.cycles.get k)) :
    Track (κ := κ) (ι := ι) (σ := σ) (τ := τ) :=
  let new := f (track.cycles.get target)
  let track₁ := removeCycle (track := track) target
  have hfresh : target.val ∉ track₁.cycles.keys := by simp [track₁, removeCycle]
  have hdisjoint₁ : ∀ k : track₁.cycles.keys, ¬new.overlaps (track₁.cycles.get k) := by
    intro k
    have hk : ↑k ∈ (track.cycles.erase target.val).keys := by
      simpa [track₁, removeCycle] using k.property
    have ⟨hne, hmem₀⟩ := Finmap.mem_keys_of_mem_erase hk
    have : track₁.cycles.get k = track.cycles.get ⟨↑k, hmem₀⟩ :=
      Finmap.get_erase (s := track.cycles) ⟨↑k, hk⟩
    rw [this]
    exact hdisjoint ⟨↑k, hmem₀⟩ fun heq => hne (congrArg Subtype.val heq)
  addCycle (track := track₁) target.val new hfresh hdisjoint₁

/-! ### `cycleAt` -/

/-- At most one cycle on a track can contain a given instant. -/
public theorem mem_unique (time : τ) {k1 k2 : track.cycles.keys}
    (h1 : time ∈ track.cycles.get k1) (h2 : time ∈ track.cycles.get k2) :
    k1 = k2 := by
  by_contra hne
  exact track.no_overlaps hne (Cycle.overlaps_of_common_point h1 h2)

/-- The unique key whose cycle contains `time`, if any. -/
@[expose]
public def cycleAt (track : Track (κ := κ) (ι := ι) (σ := σ) (τ := τ)) (time : τ) :
    Option track.cycles.keys :=
  if hexists : ∃ k : track.cycles.keys, time ∈ track.cycles.get k then
    some <|
      Fintype.choose (fun k : track.cycles.keys => time ∈ track.cycles.get k) <|
        let ⟨k, hk⟩ := hexists
        ⟨k, hk, fun _ hk' => mem_unique time hk' hk⟩
  else none

private theorem mem_choose (time : τ)
    (hunique : ∃! k : track.cycles.keys, time ∈ track.cycles.get k) :
    time ∈ track.cycles.get (Fintype.choose _ hunique) :=
  Fintype.choose_spec _ hunique

/-- If a cycle contains `time`, it is exactly the key returned by `cycleAt`. -/
public theorem cycleAt_eq_of_mem (time : τ) (k : track.cycles.keys)
    (h : time ∈ track.cycles.get k) : track.cycleAt time = some k := by
  rw [cycleAt, dite_eq_left_of_eq_true (eq_true ⟨k, h⟩)]
  exact congrArg some (mem_unique time (mem_choose time _) h)

/-- `cycleAt` finds exactly the cycle that contains the instant. -/
public theorem cycleAt_iff_mem (time : τ) (k : track.cycles.keys) :
    track.cycleAt time = some k ↔ time ∈ track.cycles.get k := by
  refine ⟨fun hat => ?_, cycleAt_eq_of_mem time k⟩
  unfold cycleAt at hat
  split at hat
  · rw [← Option.some.inj hat]
    exact mem_choose time _
  · cases hat

end Track

end
