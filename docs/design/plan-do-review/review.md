# Review

The three plan views are **Plan**, **Do**, and **Review** — one short verb each. This document
is Review: a **thin retro over one cycle** after that cycle has ended. Plan structures and
schedules ([plan.md](plan.md)). Do executes ([do.md](do.md)). Shared chrome and mode switching:
[00-modes.md](00-modes.md). Desktop mapping: [review-ui.md](review-ui.md).

This is a UX spec, abstract over clients. Alpha Review closes the Plan / Do / Review loop so
dogfooding can judge the whole model. It is not a full evidence or media surface. Pictures as
completion evidence wait; this screen does not reserve layout for them.
Decisions of 2026-12-13 (thin alpha); **reframed the same day** to single-cycle Review with
outcome notes ([review-ui.md](review-ui.md)).

## What the screen is for

Review answers, for **one cycle**: what was planned into it, what finished, what is still
unfinished, what we **log** as the outcome, and what we **punt** into the next plan?

The player is **reviewing cycle X**, not browsing a multi-track collage. Including/included
cycles and parent/child goals supply **context**; they are not co-stars.

The payoff matches Do’s spirit: the view itself rewards honest planning. No scores, streaks, or
activity charts in alpha.

The person using the screen is the player.

## What the screen reads

The same plan data as Plan and Do: goals and statuses, blocks, parents, tracks, cycles,
schedule, dues — plus **outcome notes** once the wire exists (free text on the cycle and on
goals; see [review-ui.md](review-ui.md)). Display readings:

- the **cycle under review** (and quiet context for related cycles / parents / children);
- goals **scheduled into** that cycle, in two outcome buckets;
- optionally, **off-cycle goals finished during** the cycle’s interval (experiment) — finished
  (`completed`) while the interval passed, but never scheduled into that cycle. Unscheduled
  **dues** remain a Plan question.

Status words: finished work means `completed` **or** `cancelled` for bucket membership.
Review does not invent a fourth stored status.

## The review window

**One cycle** is the window. Default candidates are cycles that have **ended** (resolved
`endTime` ≤ now). The player opens a specific cycle from Plan (UB highlight / quest marker) or
from Focus’s **Unfinished Business** band — never a Review tab with no cycle
([modes-ui.md](modes-ui.md)). A cycle is **finished** (leaves UB) only as below.

Narrowing among tracks is unnecessary for the default: you pick the cycle. “Last ended on every
track at once” is **not** the model.

Now and future cycles are not review targets until they end. Review is look-back on a closed
interval, not a second Do.

## Structure (thin)

Review does **not** need the full spatial calendar as its primary surface; it reuses cycle
identity from Plan. Layout: [review-ui.md](review-ui.md).

```
  Review · cycle C · [start → end) · track …

  Cycle outcome (free text)

  Finished
    completed …
    cancelled …
  Unfinished
    inProgress …
    needsAction …
```

- Two buckets only. **Finished** lists `completed` then `cancelled`. **Unfinished** lists
  `inProgress` then `needsAction`.
- **Unfinished** is residue: close by **punting** (below), not a separate “carry” label.
- Empty buckets omit or collapse.
- Row chrome stays light: title, status; due if present; optional **goal outcome** free text.
- Jump back to this cycle on Plan is welcome; duplicating the full grid on Review is not required.

## Residue is punt, not reschedule

A goal has at most one schedule placement. Moving the same goal to a later cycle with
`setSchedule` would pull it out of the ended cycle’s membership, so the retro would no longer
show that unmet work as belonging to the finished window.

**Punt** is the act that fits: create (or reuse) forward work in a future cycle, and fossilize
the unmet goal in the finished cycle (typically `cancelled` or another agreed disposition), as
composed on Do ([do.md](do.md), [tracks-cycles-api.md](../tracks-cycles-api.md)).
Unfinished rows on Review offer punt (or a jump to Do/Plan to punt). There is no separate
Review-only “carry-forward” that only rewrites schedule.

`inProgress` left in an ended cycle sits in **Unfinished** with `needsAction` — same punt path.
No extra “carried across the boundary” chrome in alpha.

## Outcome notes and remark log

- **Cycle outcome:** free text on the cycle — Review close-out. Required (with all goals
  finished) to finish the cycle / leave Unfinished Business.
- **Goal outcome:** free text on the goal — editable on Review and on **Do** when work finishes.
- **Cycle remarks:** **timestamped log entries** on the cycle — written from Do during the run;
  shown on Review as context. **Not** the same field as cycle outcome ([do-ui.md](do-ui.md),
  [review-ui.md](review-ui.md)).

Persistence is a backend/DB addition shipped with implementation.

A cycle leaves **Unfinished Business** only when it is **finished**: cycle **outcome** saved
**and** every goal scheduled into it is finished (`completed` or `cancelled`). Remarks alone do
not clear UB; the outcome alone does not clear unfinished occupants.

## Acts on this screen (alpha)

| Act | Effect |
| --- | --- |
| Open a cycle’s review | From Plan or Unfinished Business |
| Read buckets / context | No server write beyond notes |
| Edit cycle / goal outcome | Free text (wire + DB with implementation) |
| Punt unfinished residue | Same composition as Do: forward goal + fossilize unmet in this cycle |

Heavy rescheduling, dependency edits, and track surgery stay on Plan. Finishing work stays on
Do unless shared chrome already exposes it.

No attach-photo, no gallery, no evidence field.

## Shared language with Plan and Do

- Cycle membership and “current cycle” mean the same as elsewhere.
- **Finished** as a Review bucket means completed or cancelled; Do may still say “finished” for
  `completed` in running copy — bucket labels on Review follow the table above.
- Unscheduled goals that never entered the cycle stay out of schedule buckets. Off-cycle
  finishes are optional (experiment). Dues-without-schedule chrome lives on Plan.

## Out of scope for this thin alpha

- Pictures, attachments, or other completion evidence.
- Charts, scores, heatmaps, or cross-plan portfolios.
- Editing cycle bounds or track order from Review.
- Structured outcome schemas beyond free text.
- Treating unscheduled dues as Review membership (ask on Plan instead).
- Multi-track default retro (superseded by single-cycle Review).

## Experiments

Same experiments-panel pattern as Do / Plan. Alpha affordance; not new wire beyond outcomes.

### Off-cycle finishes in the window

Goals that became `completed` while this cycle’s interval passed, but were **not** scheduled
into it.

- **Omit.** Retro is schedule-defined only (occupants of this cycle).
- **Include under Finished.** One finished list, quiet mark on off-cycle ones.
- **Separate “Finished off-cycle” group.** Keeps the cycle’s planned finish set distinct.

## Locked

- **Star:** one cycle under review; entry from Plan / Unfinished Business.
- **Buckets:** Finished (completed, then cancelled); Unfinished (inProgress, then needsAction).
- **Residue:** punt (fossilize + forward goal), not `setSchedule`-only carry.
- **Outcomes / remarks:** free-text cycle outcome and goal outcome; timestamped cycle remark
  log (≠ outcome); BE+DB with implementation.
- **Unfinished Business / cycle finished:** ended cycle with cycle outcome note saved **and**
  all scheduled goals finished; otherwise it stays Unfinished Business.
