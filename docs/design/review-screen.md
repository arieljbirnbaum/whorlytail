# Review

The three plan views are **Plan**, **Do**, and **Review** — one short verb each. This document
is Review: a **thin retro** over one Whorlytail plan after work has moved. Plan structures and
schedules ([plan-screen.md](plan-screen.md)). Do executes ([do-screen.md](do-screen.md)). Shared
chrome and mode switching: [plan-modes.md](plan-modes.md).

This is a UX spec, abstract over clients. Alpha Review closes the Plan / Do / Review loop so
dogfooding can judge the whole model. It is not a full evidence or media surface. Pictures as
completion evidence wait; this screen does not reserve layout for them.
Decisions of 2026-12-13 (thin alpha).

## What the screen is for

Review answers: for a chosen window of time on this plan, what finished, what was cancelled,
what was missed, and what was scheduled into that window but is still open?

The payoff matches Do’s spirit: the view itself rewards honest planning. Checking boxes earned
nothing during Do; here the player sees the shape of what actually closed. No scores, streaks,
or activity charts in alpha.

The person using the screen is the player.

## What the screen reads

The same plan data as Plan and Do: goals and statuses, blocks, parents, tracks, cycles,
schedule, dues. No new wire. Display readings only:

- which cycles fall in the **review window**;
- goals scheduled into those cycles, grouped by outcome;
- optionally, dues that fell inside the window even when the goal had no schedule (see open
  questions).

Status words match Do: finished (`completed`), cancelled (`cancelled`), in progress
(`inProgress`). **Missed** means work whose moment has passed and that is no longer being acted
on — the same reading Do uses in the past band — not a stored status.

## The review window

Default window for alpha: on **each track**, the cycle that **most recently ended** (resolved
`endTime` ≤ now, latest such per track). Tracks with no ended cycle contribute nothing yet.
The screen shows those cycles together as one retro, labelled by track order and interval.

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
    Missed
      …
    Still open (were scheduled here)
      …

  Track 1 · …
```

- Groups are outcome buckets, not Do’s Past / Now / Next bands.
- **Still open** is the actionable residue: scheduled into the window, status still
  `needsAction` or `inProgress`. Those rows are why the loop matters — Plan can take them next.
- Empty buckets omit or collapse; do not pad with placeholder copy forests.
- Parent / dependency detail stays minimal: title and status are enough; expanding a row may
  show the cycle and due if present.

A compact link or control back to the same cycles on Plan (calendar focused on those cells) is
welcome; duplicating the full grid on Review is not required for thin alpha.

## Acts on this screen (alpha)

| Act | Effect |
| --- | --- |
| Choose window | Default last-ended per track; optional single-cycle focus |
| Read outcomes | No server write |
| Carry still-open into a next cycle | Optional playable write: `setSchedule` onto a chosen later cycle (or leave for Plan) |

Default: **carry-forward is available** as one explicit control on still-open rows, so Review is
not a dead end. Heavy rescheduling, dependency edits, and track surgery stay on Plan. Status
completion stays on Do unless shared chrome already exposes it.

No attach-photo, no gallery, no evidence field.

## Shared language with Plan and Do

- Cycle membership and “current cycle” mean the same as elsewhere.
- Finished / cancelled / missed align with Do’s past-band vocabulary; Review just gathers them
  for a closed interval instead of a scrollable past.
- Unscheduled goals that never entered the window do not appear in cycle buckets. They remain
  Plan’s pool and Do’s bands.

## Visual pointers

Reuse [site/tokens.css](../../site/tokens.css). Quieter than Do’s Now band; finished rows calm,
still-open rows a step stronger so residue is obvious. No new tokens for alpha.

## Out of scope for this thin alpha

- Pictures, attachments, or other completion evidence.
- Charts, scores, heatmaps, or cross-plan portfolios.
- Editing cycle bounds or track order from Review.
- A mandatory journal or free-text retro field (add later only if dogfooding asks).

## Open questions

1. **Window default.** Default: last ended cycle per track, shown together. Alternatives: single
   global time range (calendar week); only the track the player last focused in Plan or Do.
2. **Unscheduled dues in the window.** Default: omit (schedule-defined retro). Alternative:
   include goals whose due instant falls in the window even with no schedule.
3. **Carry-forward on Review.** Default: allow one `setSchedule` affordance on still-open rows.
   Alternative: read-only Review; all placement returns to Plan.
4. **In-progress goals in an ended cycle.** Default: list under Still open (scheduled residue).
   Alternative: a separate “carried across the boundary” label — only if dogfooding confuses
   them with forgotten needsAction work.
5. **Missed vs cancelled.** Default: keep both buckets when the client already distinguishes
   missed as a display reading; if missed is still fuzzy in the Do stub, fold ambiguous rows
   into cancelled or still-open rather than inventing a new status.
