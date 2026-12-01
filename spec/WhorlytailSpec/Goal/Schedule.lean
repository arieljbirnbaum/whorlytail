module

public import Mathlib.Data.Finset.Lattice.Fold
public import Mathlib.Order.GaloisConnection.Basic
public import WhorlytailSpec.Goal.Store

/-!
# Derived schedule

After-safe latest starts on a goal store.

* `finishBy g` is the finite meet of `g`'s due (missing ↦ `⊤`) and `startBy` of every
  goal that `g` blocks.
* `startBy g` is `residual (estimate g, finishBy g)` (missing estimate ↦ `0`),
  i.e. the latest start safe under `after`.
-/

namespace Goal

public section

open OrderDual
variable {ι : Type} [DecidableEq ι] {τ δ : Type} [Instant τ] [Duration δ] [Time τ δ]
  {store : Store (ι := ι) (τ := τ) (δ := δ)} [DecidableRel store.dependency.Adj]

/-- Missing due means no finish deadline (`⊤`). -/
public def dueExt (g : store.goals.keys) : WithTop τ :=
  match (store.get g).due with
  | some t => t
  | none => ⊤

/-- Missing estimate means zero duration. -/
public def estimateOrZero (g : store.goals.keys) : δ :=
  (store.get g).estimate.getD ⊥

/-- Lift `after` to `WithTop`: stepping from `⊤` stays `⊤`. -/
public def afterExt (d : δ) (t : WithTop τ) : WithTop τ :=
  WithTop.map (fun finite => Time.after (d, finite)) t

/-- Lift `residual` to `WithTop`: residual into `⊤` is `⊤`. -/
public def residualExt (d : δ) (t : WithTop τ) : WithTop τ :=
  WithTop.map (fun finite => Time.residual (toDual d, finite)) t

/--
Latest start safe under `after`, by well-founded recursion along `blocks`.
-/
public def startBy (g : store.goals.keys) : WithTop τ :=
  downstreamWellFounded.fix
    (fun g startByRec =>
      let finish : WithTop τ :=
        dueExt g ⊓ store.goals.keys.attach.inf fun d => if h : g blocks d then startByRec d h else ⊤
      residualExt (estimateOrZero g) finish)
    g

/-- Finish deadline: own due meet dependents' `startBy`. -/
public def finishBy (g : store.goals.keys) : WithTop τ :=
  dueExt g ⊓ store.goals.keys.attach.inf fun d => if _ : g blocks d then startBy d else ⊤

public theorem startBy_eq (g : store.goals.keys) :
    startBy g = residualExt (estimateOrZero g) (finishBy g) := by
  unfold startBy finishBy
  rw [WellFounded.fix_eq]
  rfl

public theorem finishBy_eq (g : store.goals.keys) :
    finishBy g =
      dueExt g ⊓ store.goals.keys.attach.inf fun d => if _ : g blocks d then startBy d else ⊤ := by
  simp only [finishBy]

/-- Safety: starting at `startBy` finishes by `finishBy` under `after`. -/
public theorem after_startBy_le_finishBy (g : store.goals.keys) :
    afterExt (estimateOrZero g) (startBy g) ≤ finishBy g := by
  rw [startBy_eq]
  cases finishBy g with
  | top => simp [afterExt, residualExt]
  | coe finish =>
    simpa [afterExt, residualExt] using (Time.after_residual (estimateOrZero g)).l_u_le finish

/-- Own due upper-bounds `finishBy`. -/
public theorem finishBy_le_dueExt (g : store.goals.keys) : finishBy g ≤ dueExt g :=
  inf_le_left

/-- Each blocked dependent's `startBy` upper-bounds `finishBy`. -/
public theorem finishBy_le_startBy_of_blocks {g d : store.goals.keys} (h : g blocks d) :
    finishBy g ≤ startBy d := by
  refine le_trans inf_le_right ?_
  have :=
    Finset.inf_le (Finset.mem_attach store.goals.keys d) (f := fun e =>
      if _ : g blocks e then startBy e else ⊤)
  simpa [h] using this

/-- Dependent safety: `estimate after startBy g ≤ startBy d` when `g` blocks `d`. -/
public theorem after_startBy_le_startBy_of_blocks {g d : store.goals.keys} (h : g blocks d) :
    afterExt (estimateOrZero g) (startBy g) ≤ startBy d :=
  (after_startBy_le_finishBy g).trans (finishBy_le_startBy_of_blocks h)

end

end Goal
