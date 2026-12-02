module

public import Mathlib.Data.Finset.Lattice.Fold
public import WhorlytailSpec.Backlog.Basic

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

public section

namespace Goal

open OrderDual Time
variable {D : Domain} {backlog : Backlog D}

/-- Missing due means no finish deadline (`⊤`). -/
def dueExt (g : backlog.keys) : WithTop (Moment D.Instant) :=
  match (backlog.goals.get g).due with
  | some t => Instant.moment t
  | none => ⊤

/-- A missing estimate is read as `0` (`⊥`). -/
def estimateOrZero (g : backlog.keys) : D.Duration :=
  (backlog.goals.get g).estimate.getD ⊥

/-- Lift `after` to `WithTop`: stepping from `⊤` stays `⊤`. -/
def afterExt (d : D.Duration) (t : WithTop (Moment D.Instant)) : WithTop (Moment D.Instant) :=
  WithTop.map (afterMoment d) t

/-- Lift `residual` to `WithTop`: residual into `⊤` is `⊤`. -/
def residualExt (d : D.Duration) (t : WithTop (Moment D.Instant)) : WithTop (Moment D.Instant) :=
  WithTop.map (residualMoment d) t

/-- Latest start that is not already late under the lower-bound estimate. -/
def startBy (g : backlog.keys) : WithTop (Moment D.Instant) :=
  downstreamWellFounded.fix
    (fun g startByRec =>
      let finish : WithTop (Moment D.Instant) :=
        dueExt g ⊓
          backlog.keys.attach.inf fun d => if h : g blocks d then startByRec d h else ⊤
      residualExt (estimateOrZero g) finish)
    g

/-- The latest finish allowed by `g`'s dependents: the meet of their `startBy` (`⊤` if none). -/
@[expose]
def downstreamFinishBy (g : backlog.keys) : WithTop (Moment D.Instant) :=
  backlog.keys.attach.inf fun d => if _ : g blocks d then startBy d else ⊤

/-- Finish deadline past which `g` is already late: own due meet dependents' `startBy`. -/
def finishBy (g : backlog.keys) : WithTop (Moment D.Instant) :=
  dueExt g ⊓ downstreamFinishBy g

theorem startBy_eq (g : backlog.keys) :
    startBy g = residualExt (estimateOrZero g) (finishBy g) := by
  unfold startBy finishBy downstreamFinishBy
  rw [WellFounded.fix_eq]
  rfl

/-- The lower-bound estimate, applied after `startBy`, still meets `finishBy`. -/
theorem estimate_after_startBy_le_finishBy (g : backlog.keys) :
    afterExt (estimateOrZero g) (startBy g) ≤ finishBy g := by
  rw [startBy_eq]
  cases finishBy g with
  | top => simp [afterExt, residualExt]
  | coe finish =>
    simpa [afterExt, residualExt] using
      (afterMoment_residualMoment (estimateOrZero g)).l_u_le finish

/-- Own due upper-bounds `finishBy`. -/
theorem finishBy_le_dueExt (g : backlog.keys) : finishBy g ≤ dueExt g :=
  inf_le_left

/-- Each blocked dependent's `startBy` upper-bounds `finishBy`. -/
theorem finishBy_le_startBy_of_blocks {g d : backlog.keys} (h : g blocks d) :
    finishBy g ≤ startBy d := by
  refine le_trans inf_le_right ?_
  unfold downstreamFinishBy
  have :=
    Finset.inf_le (Finset.mem_attach backlog.keys d) (f := fun e =>
      if _ : g blocks e then startBy e else ⊤)
  simpa [h] using this

/--
The lower-bound estimate, applied after `startBy`, still meets a blocked
dependent's `startBy`.
-/
theorem estimate_after_startBy_le_startBy_of_blocks {g d : backlog.keys}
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
def IsLate (g : backlog.keys) : Prop :=
  finishBy g < dueExt g

instance decidableIsLate (g : backlog.keys) : Decidable (IsLate g) := by
  unfold IsLate
  infer_instance

theorem isLate_iff_downstreamFinishBy_lt_dueExt (g : backlog.keys) :
    IsLate g ↔ downstreamFinishBy g < dueExt g := by
  rw [IsLate, finishBy, inf_lt_left, not_le]

/--
`g` is unfinished and `now` is past its `finishBy`: `g` or one of its
dependents misses its due date.
-/
@[expose]
def Overdue (g : backlog.keys) (now : D.Instant) : Prop :=
  IsUnfinished g ∧ finishBy g < Instant.moment now

instance decidableOverdue (g : backlog.keys) (now : D.Instant) : Decidable (Overdue g now) := by
  unfold Overdue
  infer_instance

/--
`g` still needs action and `now` is past its `startBy`: starting now, even the
lower-bound estimate finishes after `finishBy`.
-/
@[expose]
def ShouldHaveStarted (g : backlog.keys) (now : D.Instant) : Prop :=
  NeedsAction g ∧ startBy g < Instant.moment now

instance decidableShouldHaveStarted (g : backlog.keys) (now : D.Instant) :
    Decidable (ShouldHaveStarted g now) := by
  unfold ShouldHaveStarted
  infer_instance

/-- Starting at `now` after a `ShouldHaveStarted` warning cannot meet `finishBy`. -/
theorem finishBy_lt_estimate_after_now_of_shouldHaveStarted {g : backlog.keys}
    {now : D.Instant} (hwarn : ShouldHaveStarted g now) :
    finishBy g < afterExt (estimateOrZero g) (Instant.moment now) := by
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
      not_le.mpr startedTooLate
        ((afterMoment_residualMoment (estimateOrZero g)).le_iff_le.mp meetsFinish)

/--
`g`'s due can slip by `d` without passing `downstreamFinishBy`.
`Duration` has no subtraction, so clearance is the set of slips it admits rather
than a difference `downstreamFinishBy g − dueExt g`.
With no due (`⊤`), a slip is admitted only when `downstreamFinishBy g` is also `⊤`.
-/
@[expose]
def HasClearance (g : backlog.keys) (d : D.Duration) : Prop :=
  afterExt d (dueExt g) ≤ downstreamFinishBy g

instance decidableHasClearance (g : backlog.keys) (d : D.Duration) :
    Decidable (HasClearance g d) := by
  unfold HasClearance
  infer_instance

end Goal

end
