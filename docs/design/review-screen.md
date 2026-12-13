# Review

The three plan views are **Plan**, **Do**, and **Review** — one short verb each. This document
is Review: a **thin retro** over one Whorlytail plan after work has moved. Plan structures and
schedules ([plan-screen.md](plan-screen.md)). Do executes ([do-screen.md](do-screen.md)). Shared
chrome and mode switching: [plan-modes.md](plan-modes.md).

This is a UX spec, abstract over clients. Alpha Review closes the Plan / Do / Review loop so
dogfooding can judge the whole model. It is not a full evidence or media surface. Pictures as
completion evidence wait; this screen does not reserve layout for them.
Decisions of 2026-12-13 (thin alpha); open questions closed or moved the same day.

## What the screen is for

Review answers: for a chosen window of time on this plan, what finished, what was cancelled,
and what was scheduled into that window but is still open?

The payoff matches Do’s spirit: the view itself rewards honest planning. Checking boxes earned
nothing during Do; here the player sees the shape of what actually closed. No scores, streaks,
or activity charts in alpha.

The person using the screen is the player.

## What the screen reads

The same plan data as Plan and Do: goals and statuses, blocks, parents, tracks, cycles,
schedule, dues. No new wire. Display readings only:

- which cycles fall in the **review window**;
- goals **scheduled into** those cycles, grouped by outcome;
- optionally, **off-cycle goals finished during** the window (experiment below) — finished
  (`completed`) while the window’s time passed, but never scheduled into that cycle (or any
  cycle). Unscheduled **dues** are a Plan question, not Review’s.

Status words match Do: finished (`completed`), cancelled (`cancelled`), in progress
(`inProgress`). Review does not invent a fourth stored status.

## The review window

On **each track**, the cycle that **most recently ended** (resolved `endTime` ≤ now, latest such
per track). Tracks with no ended cycle contribute nothing yet. The screen shows those cycles
together as one retro, labelled by track order and interval.

The player can narrow to a single cycle (pick one cell’s worth) once multi-track retros feel
noisy. Extending the window to “this cycle and the previous one” per track can wait; start with
the last ended cycle only.

Now and future cycles are out of the default window. Review is look-back, not a second Do.

## Layout (thin)

Portrait-first, one column is enough for alpha. Review does **not** need the full spatial
calendar as its primary chrome; it reuses cycle identity from Plan:

```
  Review · last ended cycles

  Track 0 · [start → end)
    Finished
      …
    Cancelled
      …
    Still open (were scheduled here)
      …

  Track 1 · …
```

- Groups are outcome buckets, not Do’s Past / Now / Next bands.
- **Still open** is scheduled into the window with status still `needsAction` or `inProgress`
  (including work that crossed the cycle end still in progress). Those rows are residue: the
  loop closes by **punting** them forward (below), not by a separate “carry” label.
- Empty buckets omit or collapse; do not pad with placeholder copy forests.
- Parent / dependency detail stays minimal: title and status are enough; expanding a row may
  show the cycle and due if present.

A compact link or control back to the same cycles on Plan (calendar focused on those cells) is
welcome; duplicating the full grid on Review is not required for thin alpha.

## Residue is punt, not reschedule

A goal has at most one schedule placement. Moving the same goal to a later cycle with
`setSchedule` would pull it out of the ended cycle’s membership, so the retro would no longer
show that unmet work as belonging to the finished window.

**Punt** is the act that fits: create (or reuse) forward work in a future cycle, and fossilize
the unmet goal in the finished cycle (typically `cancelled` or another agreed disposition), as
composed on Do ([do-screen.md](do-screen.md), [tracks-cycles-api.md](tracks-cycles-api.md)).
Still-open rows on Review offer punt (or a jump to Do/Plan to punt). There is no separate
Review-only “carry-forward” that only rewrites schedule.

In-progress goals left in an ended cycle are the same residue bucket — still open — and the
same punt path. No extra “carried across the boundary” chrome in alpha.

## Acts on this screen (alpha)

| Act | Effect |
| --- | --- |
| Choose window | Default last-ended per track; optional single-cycle focus |
| Read outcomes | No server write |
| Punt still-open residue | Same composition as Do: forward goal + fossilize unmet in this cycle |

Heavy rescheduling, dependency edits, and track surgery stay on Plan. Finishing work stays on
Do unless shared chrome already exposes it.

No attach-photo, no gallery, no evidence field.

## Shared language with Plan and Do

- Cycle membership and “current cycle” mean the same as elsewhere.
- Finished / cancelled match Do’s vocabulary; Review gathers them for a closed interval.
- Unscheduled goals that never entered the window stay out of schedule buckets. Off-cycle
  finishes are optional (experiment). Dues-without-schedule chrome lives on Plan.

## Visual pointers

Reuse [site/tokens.css](../../site/tokens.css). Quieter than Do’s Now band; finished rows calm,
still-open rows a step stronger so residue is obvious. No new tokens for alpha.

## Out of scope for this thin alpha

- Pictures, attachments, or other completion evidence.
- Charts, scores, heatmaps, or cross-plan portfolios.
- Editing cycle bounds or track order from Review.
- A mandatory journal or free-text retro field (add later only if dogfooding asks).
- Treating unscheduled dues as Review membership (ask on Plan instead).

## Experiments

Same experiments-panel pattern as Do / Plan. Alpha affordance; not new wire.

### Off-cycle finishes in the window

Goals that became `completed` while the window’s time passed, but were **not** scheduled into
that cycle.

- **Omit.** Retro is schedule-defined only (cells’ occupants).
- **Include under Finished.** One finished list: scheduled finishes and off-cycle finishes,
  with a quiet mark on the off-cycle ones.
- **Separate “Finished off-cycle” group.** Keeps the cycle’s planned finish set distinct.

## Locked

- **Window default:** last ended cycle per track, shown together.
- **Residue:** punt (fossilize + forward goal), not `setSchedule`-only carry.
- **Still open** covers both `needsAction` and `inProgress` left on the ended cycle — no third
  bucket for “crossed the boundary.”
