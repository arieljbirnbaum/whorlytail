module

public import Mathlib.Data.Finset.Lattice.Fold
public import Mathlib.Order.GaloisConnection.Basic
public import WhorlytailSpec.Backlog

/-!
# Derived schedule

Optimistic lateness bounds on a backlog. Estimates are lower bounds,
and a missing estimate counts as `0` (`⊥`). Estimates of parallel goals are
not summed (unlimited capacity). Thus `finishBy` and `startBy` are necessary
deadlines, not sufficient ones: starting after `startBy` already misses the
due date under this lower-bound reading; starting on time does not guarantee
success. A lateness warning from these bounds never fires falsely.

* `finishBy g` is the finite meet of `g`'s due (missing ↦ `⊤`) and `startBy` of every
  goal that `g` blocks.
* `startBy g` is `residual (estimate g, finishBy g)` (missing estimate ↦ `0`).
-/

namespace Goal

public section

open OrderDual Time
variable {ι : Type} [DecidableEq ι] {τ δ : Type} [Instant τ] [Duration δ] [Time τ δ]
  {backlog : Backlog (ι := ι) (τ := τ) (δ := δ)}

/-- Missing due means no finish deadline (`⊤`). -/
public def dueExt (g : backlog.goals.keys) : WithTop τ :=
  match (backlog.get g).due with
  | some t => t
  | none => ⊤

/-- A missing estimate is read as `0` (`⊥`). -/
public def estimateOrZero (g : backlog.goals.keys) : δ :=
  (backlog.get g).estimate.getD ⊥

/-- Lift `after` to `WithTop`: stepping from `⊤` stays `⊤`. -/
public def afterExt (d : δ) (t : WithTop τ) : WithTop τ :=
  WithTop.map (fun finite => d after finite) t

/-- Lift `residual` to `WithTop`: residual into `⊤` is `⊤`. -/
public def residualExt (d : δ) (t : WithTop τ) : WithTop τ :=
  WithTop.map (fun finite => d residual finite) t

/-- Latest start that is not already late under the lower-bound estimate. -/
public def startBy (g : backlog.goals.keys) : WithTop τ :=
  downstreamWellFounded.fix
    (fun g startByRec =>
      let finish : WithTop τ :=
        dueExt g ⊓
          backlog.goals.keys.attach.inf fun d => if h : g blocks d then startByRec d h else ⊤
      residualExt (estimateOrZero g) finish)
    g

/-- The latest finish allowed by `g`'s dependents: the meet of their `startBy` (`⊤` if none). -/
@[expose]
public def downstreamFinishBy (g : backlog.goals.keys) : WithTop τ :=
  backlog.goals.keys.attach.inf fun d => if _ : g blocks d then startBy d else ⊤

/-- Finish deadline past which `g` is already late: own due meet dependents' `startBy`. -/
public def finishBy (g : backlog.goals.keys) : WithTop τ :=
  dueExt g ⊓ downstreamFinishBy g

public theorem startBy_eq (g : backlog.goals.keys) :
    startBy g = residualExt (estimateOrZero g) (finishBy g) := by
  unfold startBy finishBy downstreamFinishBy
  rw [WellFounded.fix_eq]
  rfl

/-- The lower-bound estimate, applied after `startBy`, still meets `finishBy`. -/
public theorem estimate_after_startBy_le_finishBy (g : backlog.goals.keys) :
    afterExt (estimateOrZero g) (startBy g) ≤ finishBy g := by
  rw [startBy_eq]
  cases finishBy g with
  | top => simp [afterExt, residualExt]
  | coe finish =>
    simpa [afterExt, residualExt] using (Time.after_residual (estimateOrZero g)).l_u_le finish

/-- Own due upper-bounds `finishBy`. -/
public theorem finishBy_le_dueExt (g : backlog.goals.keys) : finishBy g ≤ dueExt g :=
  inf_le_left

/-- Each blocked dependent's `startBy` upper-bounds `finishBy`. -/
public theorem finishBy_le_startBy_of_blocks {g d : backlog.goals.keys} (h : g blocks d) :
    finishBy g ≤ startBy d := by
  refine le_trans inf_le_right ?_
  unfold downstreamFinishBy
  have :=
    Finset.inf_le (Finset.mem_attach backlog.goals.keys d) (f := fun e =>
      if _ : g blocks e then startBy e else ⊤)
  simpa [h] using this

/--
The lower-bound estimate, applied after `startBy`, still meets a blocked
dependent's `startBy`.
-/
public theorem estimate_after_startBy_le_startBy_of_blocks {g d : backlog.goals.keys}
    (h : g blocks d) : afterExt (estimateOrZero g) (startBy g) ≤ startBy d :=
  (estimate_after_startBy_le_finishBy g).trans (finishBy_le_startBy_of_blocks h)

/-!
### Lateness warnings

Soft relations derived from the optimistic bounds above. Because `startBy` and
`finishBy` are necessary deadlines under the lower-bound reading of estimates,
each warning names a goal that is already late, never one that merely might be.
-/

/--
`g`'s own due is later than its dependents allow: meeting the due exactly would
already make a dependent late.
-/
@[expose]
public def isLate (g : backlog.goals.keys) : Prop :=
  finishBy g < dueExt g

public instance decidableIsLate (g : backlog.goals.keys) : Decidable (isLate g) :=
  inferInstanceAs <| Decidable (finishBy g < dueExt g)

public theorem isLate_iff_downstreamFinishBy_lt_dueExt (g : backlog.goals.keys) :
    isLate g ↔ downstreamFinishBy g < dueExt g := by
  rw [isLate, finishBy, inf_lt_left, not_le]

/--
`g` is unfinished and `now` is past its `finishBy`: `g` or one of its
dependents misses its due date.
-/
@[expose]
public def overdue (g : backlog.goals.keys) (now : τ) : Prop :=
  isUnfinished g ∧ finishBy g < now

public instance decidableOverdue (g : backlog.goals.keys) (now : τ) : Decidable (overdue g now) :=
  inferInstanceAs <| Decidable (isUnfinished g ∧ finishBy g < now)

/--
`g` still needs action and `now` is past its `startBy`: starting now, even the
lower-bound estimate finishes after `finishBy`.
-/
@[expose]
public def shouldHaveStarted (g : backlog.goals.keys) (now : τ) : Prop :=
  needsAction g ∧ startBy g < now

public instance decidableShouldHaveStarted (g : backlog.goals.keys) (now : τ) :
    Decidable (shouldHaveStarted g now) :=
  inferInstanceAs <| Decidable (needsAction g ∧ startBy g < now)

/-- Starting at `now` after a `shouldHaveStarted` warning cannot meet `finishBy`. -/
public theorem finishBy_lt_estimate_after_now_of_shouldHaveStarted {g : backlog.goals.keys}
    {now : τ} (hwarn : shouldHaveStarted g now) :
    finishBy g < afterExt (estimateOrZero g) now := by
  have startedTooLate := hwarn.2
  rw [startBy_eq] at startedTooLate
  cases hfinish : finishBy g with
  | top =>
    rw [hfinish] at startedTooLate
    simp [residualExt] at startedTooLate
  | coe finish =>
    rw [hfinish] at startedTooLate
    simp only [residualExt, WithTop.map_coe, WithTop.coe_lt_coe] at startedTooLate
    simp only [afterExt, WithTop.map_coe, WithTop.coe_lt_coe]
    exact lt_of_not_ge fun meetsFinish =>
      not_le.mpr startedTooLate ((Time.after_residual (estimateOrZero g)).le_iff_le.mp meetsFinish)

/--
`g`'s due can slip by `d` without passing `downstreamFinishBy`.
`Duration` has no subtraction, so clearance is the set of slips it admits rather
than a difference `downstreamFinishBy g − dueExt g`.
With no due (`⊤`), a slip is admitted only when `downstreamFinishBy g` is also `⊤`.
-/
@[expose]
public def hasClearance (g : backlog.goals.keys) (d : δ) : Prop :=
  afterExt d (dueExt g) ≤ downstreamFinishBy g

public instance decidableHasClearance (g : backlog.goals.keys) (d : δ) :
    Decidable (hasClearance g d) :=
  inferInstanceAs <| Decidable (afterExt d (dueExt g) ≤ downstreamFinishBy g)

end

end Goal
