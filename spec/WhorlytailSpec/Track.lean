module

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

/-! ### `cycleAt`

Exhaustively fold the finite map. A second distinct hit is `conflict` (ruled out on a
well-formed track), which makes the step right-commutative. -/

private inductive CycleAtAcc (ι : Type) where
  | none
  | found (uid : Uid ι)
  | conflict

private def cycleAtStep (time : τ) (acc : CycleAtAcc ι) (uid : Uid ι) (c : Cycle τ) :
    CycleAtAcc ι :=
  if c.contains time then
    match acc with
    | .none => .found uid
    | .found uid' => if uid = uid' then .found uid' else .conflict
    | .conflict => .conflict
  else acc

private theorem cycleAtStep_comm (time : τ) (d : CycleAtAcc ι) (a₁ : Uid ι) (b₁ : Cycle τ)
    (a₂ : Uid ι) (b₂ : Cycle τ) :
    cycleAtStep time (cycleAtStep time d a₁ b₁) a₂ b₂ =
      cycleAtStep time (cycleAtStep time d a₂ b₂) a₁ b₁ := by
  cases d with
  | none =>
    by_cases hb₁ : b₁.contains time <;> by_cases hb₂ : b₂.contains time <;>
      simp [cycleAtStep, hb₁, hb₂]
    · by_cases heq : a₁ = a₂ <;> simp [heq, Eq.comm]
  | found
    uid =>
    by_cases hb₁ : b₁.contains time <;> by_cases hb₂ : b₂.contains time <;>
      simp [cycleAtStep, hb₁, hb₂]
    · by_cases h₁ : a₁ = uid <;> by_cases h₂ : a₂ = uid <;> simp [h₁, h₂]
  | conflict =>
    by_cases hb₁ : b₁.contains time <;> by_cases hb₂ : b₂.contains time <;>
      simp [cycleAtStep, hb₁, hb₂]

private def entryStep (time : τ) (d : CycleAtAcc ι) (e : Sigma fun _ : Uid ι => Cycle τ) :
    CycleAtAcc ι :=
  cycleAtStep time d e.1 e.2

private instance entryStep_comm (time : τ) :
    RightCommutative (entryStep (ι := ι) (τ := τ) time) where
  right_comm d e₁ e₂ := cycleAtStep_comm time d e₁.1 e₁.2 e₂.1 e₂.2

/-- Note: `track` is only used in the body, so call sites must pass `(track := track)`. -/
private def cycleAtFold (time : τ) : CycleAtAcc ι :=
  track.cycles.entries.foldl (entryStep time) .none

/-- The unique key whose cycle contains `time`, if any. -/
public def cycleAt (time : τ) : Option track.cycles.keys :=
  match cycleAtFold (track := track) time with
  | .found uid => if h : uid ∈ track.cycles.keys then some ⟨uid, h⟩ else none
  | .none | .conflict => none

/-- At most one cycle on a track can contain a given instant. -/
public theorem contains_unique (time : τ) {k1 k2 : track.cycles.keys}
    (h1 : (lookup track.cycles k1).contains time) (h2 : (lookup track.cycles k2).contains time) :
    k1 = k2 := by
  by_contra hne
  exact track.no_overlaps hne (Cycle.overlaps_of_common_point h1 h2)

/-- Spec of the fold accumulator over a multiset of entries. -/
private inductive CycleAtSpec (time : τ) :
    Multiset (Sigma fun _ : Uid ι => Cycle τ) → CycleAtAcc ι → Prop where
  | none {s} : (∀ e ∈ s, ¬e.2.contains time) → CycleAtSpec time s .none
  |
  found {s} (uid : Uid ι) (c : Cycle τ) :
    ⟨uid, c⟩ ∈ s →
      c.contains time → (∀ e ∈ s, e.2.contains time → e.1 = uid) → CycleAtSpec time s (.found uid)
  |
  conflict {s} :
    (∃ e₁ ∈ s, ∃ e₂ ∈ s, e₁.1 ≠ e₂.1 ∧ e₁.2.contains time ∧ e₂.2.contains time) →
      CycleAtSpec time s .conflict

private theorem cycleAtSpec_step (time : τ) {s : Multiset (Sigma fun _ : Uid ι => Cycle τ)}
    {acc : CycleAtAcc ι} (e : Sigma fun _ : Uid ι => Cycle τ) (hspec : CycleAtSpec time s acc) :
    CycleAtSpec time (e ::ₘ s) (cycleAtStep time acc e.1 e.2) := by
  by_cases hc : e.2.contains time
  · cases hspec with
    | none hnone =>
      simp [cycleAtStep, hc]
      exact
        .found e.1 e.2 (Multiset.mem_cons_self _ _) hc fun e' he' hec => by
          rw [Multiset.mem_cons] at he'
          exact
            he'.elim
              (fun h => by
                cases h; rfl)
              fun hs => absurd hec (hnone e' hs)
    | found uid c hmem hc' huniq =>
      simp [cycleAtStep, hc]
      by_cases huid : e.1 = uid <;> simp [huid]
      · exact
          .found uid c (Multiset.mem_cons_of_mem hmem) hc' fun e' he' hec => by
            rw [Multiset.mem_cons] at he'
            exact
              he'.elim
                (fun h => by
                  cases h; exact huid)
                fun hs => huniq e' hs hec
      · exact
          .conflict
            ⟨⟨uid, c⟩, Multiset.mem_cons_of_mem hmem, e, Multiset.mem_cons_self _ _, Ne.symm huid,
              hc', hc⟩
    | conflict h =>
      simp [cycleAtStep, hc]
      obtain ⟨e₁, he₁, e₂, he₂, hne, hc₁, hc₂⟩ := h
      exact
        .conflict
          ⟨e₁, Multiset.mem_cons_of_mem he₁, e₂, Multiset.mem_cons_of_mem he₂, hne, hc₁, hc₂⟩
  · cases hspec with
    | none hnone =>
      simp [cycleAtStep, hc]
      exact
        .none fun e' he' => by
          rw [Multiset.mem_cons] at he'
          exact
            he'.elim
              (fun h => by
                cases h; exact hc)
              (hnone e')
    | found uid c hmem hc' huniq =>
      simp [cycleAtStep, hc]
      exact
        .found uid c (Multiset.mem_cons_of_mem hmem) hc' fun e' he' hec => by
          rw [Multiset.mem_cons] at he'
          exact
            he'.elim
              (fun h => by
                cases h; exact absurd hec hc)
              fun hs => huniq e' hs hec
    | conflict h =>
      simp [cycleAtStep, hc]
      obtain ⟨e₁, he₁, e₂, he₂, hne, hc₁, hc₂⟩ := h
      exact
        .conflict
          ⟨e₁, Multiset.mem_cons_of_mem he₁, e₂, Multiset.mem_cons_of_mem he₂, hne, hc₁, hc₂⟩

private theorem cycleAtSpec_foldl (time : τ) {s : Multiset (Sigma fun _ : Uid ι => Cycle τ)}
    {acc : CycleAtAcc ι} (hacc : CycleAtSpec time s acc)
    (t : Multiset (Sigma fun _ : Uid ι => Cycle τ)) :
    CycleAtSpec time (s + t) (t.foldl (entryStep time) acc) := by
  induction t using Multiset.induction_on generalizing s acc with
  | empty => simpa using hacc
  | cons e t ih =>
    rw [Multiset.foldl_cons, Multiset.add_cons]
    simpa [entryStep] using ih (cycleAtSpec_step time e hacc)

private theorem cycleAt_spec (time : τ) :
    CycleAtSpec time track.cycles.entries (cycleAtFold (track := track) time) := by
  change CycleAtSpec time track.cycles.entries (track.cycles.entries.foldl (entryStep time) .none)
  have hempty : CycleAtSpec time (∅ : Multiset (Sigma fun _ : Uid ι => Cycle τ)) .none :=
    .none (by simp)
  convert cycleAtSpec_foldl time hempty track.cycles.entries
  exact (Multiset.zero_add _).symm

private theorem mem_keys_of_mem_entries {uid : Uid ι} {c : Cycle τ}
    (h : ⟨uid, c⟩ ∈ track.cycles.entries) : uid ∈ track.cycles.keys := by
  have : track.cycles.lookup uid = some c := (Finmap.lookup_eq_some_iff).2 h
  exact Finmap.mem_keys.mpr (Finmap.lookup_isSome.1 (by simp [this]))

private theorem lookup_eq_of_mem_entries {uid : Uid ι} {c : Cycle τ}
    (h : ⟨uid, c⟩ ∈ track.cycles.entries) (hmem : uid ∈ track.cycles.keys) :
    lookup track.cycles ⟨uid, hmem⟩ = c := by
  have : track.cycles.lookup uid = some c := (Finmap.lookup_eq_some_iff).2 h
  simp [lookup, Finmap.get, this]

private theorem mem_entries_lookup (k : track.cycles.keys) :
    ⟨↑k, lookup track.cycles k⟩ ∈ track.cycles.entries := by
  refine (Finmap.lookup_eq_some_iff).1 ?_
  simp [lookup, Finmap.get]

/-- If a cycle contains `time`, it is exactly the key returned by `cycleAt`. -/
public theorem cycleAt_eq_of_contains (time : τ) (k : track.cycles.keys)
    (h : (lookup track.cycles k).contains time) : cycleAt time = some k := by
  have hentry := mem_entries_lookup (track := track) k
  have hspec := cycleAt_spec (track := track) time
  dsimp [cycleAt]
  cases hfold : cycleAtFold (track := track) time with
  | none =>
    cases show CycleAtSpec time track.cycles.entries .none from hfold ▸ hspec with
    | none hnone => exact absurd h (hnone _ hentry)
  | found uid =>
    cases show CycleAtSpec time track.cycles.entries (.found uid) from hfold ▸ hspec with
    | found _ c he _ huniq =>
      have hk : ↑k = uid := huniq _ hentry h
      have hmem : uid ∈ track.cycles.keys := mem_keys_of_mem_entries he
      simp only [hmem]
      exact congrArg some (Subtype.ext (a1 := ⟨uid, hmem⟩) (a2 := k) hk.symm)
  | conflict =>
    cases show CycleAtSpec time track.cycles.entries .conflict from hfold ▸ hspec with
    | conflict hconf =>
      obtain ⟨e₁, he₁, e₂, he₂, hne, hc₁, hc₂⟩ := hconf
      have m₁ := mem_keys_of_mem_entries he₁
      have m₂ := mem_keys_of_mem_entries he₂
      have huniq :=
        contains_unique (track := track) time
          (by
            rw [lookup_eq_of_mem_entries he₁ m₁]; exact hc₁)
          (by
            rw [lookup_eq_of_mem_entries he₂ m₂]; exact hc₂)
      exact absurd (congrArg Subtype.val huniq) hne

/-- `cycleAt` finds exactly the cycle that contains the instant. -/
public theorem cycleAt_iff_contains (time : τ) (k : track.cycles.keys) :
    cycleAt (track := track) time = some k ↔ (lookup track.cycles k).contains time := by
  refine ⟨fun hat => ?_, cycleAt_eq_of_contains time k⟩
  have hspec := cycleAt_spec (track := track) time
  dsimp only [cycleAt] at hat
  cases hfold : cycleAtFold (track := track) time with
  | none => simp [hfold] at hat
  | conflict => simp [hfold] at hat
  | found uid =>
    cases show CycleAtSpec time track.cycles.entries (.found uid) from hfold ▸ hspec with
    | found _ c he hc _ =>
      have hmem : uid ∈ track.cycles.keys := mem_keys_of_mem_entries he
      simp only [hfold, hmem, ↓reduceDIte, Option.some.injEq] at hat
      subst hat
      rw [lookup_eq_of_mem_entries he hmem]
      exact hc

end Track

end
