# Plan, Do, and Review

One open Whorlytail plan has three views: **Plan**, **Do**, and **Review**. Each name is a short
verb. Specs: [plan.md](plan.md), [do.md](do.md),
[review.md](review.md). Wire underneath:
[tracks-cycles-api.md](../tracks-cycles-api.md). Desktop locks: [plan-ui.md](plan-ui.md), [do-ui.md](do-ui.md), [review-ui.md](review-ui.md).
Older device seeds: [ui-draft.md](ui-draft.md).

This note is only mode meaning and how the spatial calendar shows up across Plan and Do. It does
not replace those specs.
Decisions of 2026-12-13 (thin alpha).

## Mode chrome

- The signed-in shell keeps session and plan list as they are. Opening a plan enters the three
  modes for that plan.
- A single control switches **Plan / Do / Review**. The active mode is always visible. Labels
  are exactly those three words. Control shape (tabs, segmented control, …) is UI.
- Switching mode does not change plan, version, or pending overlay. The same visible plan copy
  feeds all three.
- **Default mode:** last-used mode for that plan. If there is no remembered mode yet (first open
  of the plan in this client), land on **Do**.

## Same model, different reading

| Mode | Job | Primary reading |
| --- | --- | --- |
| Plan | Structure and schedule | Spatial calendar + goal tray ([plan-ui.md](plan-ui.md)) |
| Do | Act on what is open now | Band column + left chronometer strip ([do-ui.md](do-ui.md)) |
| Review | Look back on **one ended cycle** | Finished / Unfinished buckets + outcome notes ([review-ui.md](review-ui.md)) |

Nothing is filtered out of the plan data by mode. Compression and emphasis change. A goal
scheduled into a cycle is a cell occupant on Plan, a prominence cue on Do, and (once that cycle
has ended) a retro row on Review.

## Spatial calendar across Plan and Do

The spatial calendar is Whorlytail’s identity versus list-first planners. It is **first-class
on Plan**. Do does not reimplement the full grid in alpha.

- **Plan** draws tracks × time. Current cycles contain now (per-track marks on desktop). Schedule
  is literal placement into cycles from the goal tray. Hierarchy is track order and parent links
  ([plan-ui.md](plan-ui.md)).
- **Do** keeps the band reading. It **reads** the same schedule: goals in a current cycle get
  full prominence in the band where they can be acted on; out-of-cycle actionable goals stay
  visible but quieter (see Do). Desktop calendar context: Plan collapses to a **left chronometer
  strip** (remaining time in current cycles) while Do slides in from the right
  ([do-ui.md](do-ui.md)). Unfinished Business is a strong Do cue with priority over Now.
- **Review** is reviewing **one cycle** (entry from Plan or Unfinished Business). Context may
  name related cycles; jump into Plan focused on that cell is welcome. Review does not become a
  second calendar editor ([review-ui.md](review-ui.md)).

If a later Do layout adds a hierarchy axis beside the bands, that axis should stay compatible
with Plan’s track order — same tracks, same scale reading — rather than inventing a parallel
taxonomy. Concrete landscape / portrait mappings are UI draft material.

## Locked

- **Default mode on open:** last-used per plan; first open → Do.
- **Plan empty state:** empty calendar with an obvious add-track path (see Plan). No setup
  wizard before modes.

## Deferred

- Mobile mappings for Plan / Do / Review continuum.
- Optional Do hierarchy axis beside bands (must rhyme with Plan tray grammar if added).
