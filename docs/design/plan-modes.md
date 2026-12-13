# Plan, Do, and Review

One open Whorlytail plan has three views: **Plan**, **Do**, and **Review**. Each name is a short
verb. Specs: [plan-screen.md](plan-screen.md), [do-screen.md](do-screen.md),
[review-screen.md](review-screen.md). Wire underneath:
[tracks-cycles-api.md](tracks-cycles-api.md).

This note is only mode chrome and how the spatial calendar shows up across Plan and Do. It does
not replace those specs.
Decisions of 2026-12-13 (thin alpha).

## Mode chrome

- The signed-in shell keeps session and plan list as they are. Opening a plan enters the three
  modes for that plan.
- A single control switches **Plan / Do / Review** (segmented control, tabs, or equivalent). The
  active mode is always visible. Labels are exactly those three words.
- Switching mode does not change plan, version, or pending overlay. The same visible plan copy
  feeds all three.
- Deep links or remembered last mode per plan are optional; default landing for a newly opened
  plan stays **Do** until dogfooding says otherwise (execution is the daily home; Plan and
  Review are entered on purpose).

## Same model, different reading

| Mode | Job | Primary layout |
| --- | --- | --- |
| Plan | Structure and schedule | Spatial calendar: tracks × cycles, plus unscheduled pool |
| Do | Act on what is open now | Portrait column: Past / Now / Next / further |
| Review | Look back on a closed window | Thin outcome list per ended cycle |

Nothing is filtered out of the plan data by mode. Compression and emphasis change. A goal
scheduled into a cycle is a cell occupant on Plan, a prominence cue on Do, and (once that cycle
has ended) a retro row on Review.

## Spatial calendar across Plan and Do

The spatial calendar is Whorlytail’s identity versus list-first planners. It is **first-class
on Plan**. Do does not reimplement the full grid in alpha.

- **Plan** draws tracks × time. Current cycles are the cells that contain now. Schedule is
  literal placement into cells. Hierarchy is track order and parent links.
- **Do** keeps the band column. It **reads** the same schedule: goals in a current cycle get
  full prominence in the band where they can be acted on; out-of-cycle actionable goals stay
  visible but quieter (see Do). A small cue (cycle mark, track ordinal) on a row is enough to
  point back at the calendar without painting the grid.
- **Review** names the cycles in its window; it may offer a jump into Plan focused on those
  cells. It does not become a second calendar editor.

When landscape Do later adds a horizontal hierarchy axis, that axis should stay compatible with
Plan’s track order — same tracks, same scale reading — rather than inventing a parallel
taxonomy.

## Visual pointers

Shared chrome uses [site/tokens.css](../../site/tokens.css). Mode labels should not overpower
the plan title. Active mode uses existing ink/rust contrast; no extra accent system for modes
in alpha.

## Open questions

1. **Default mode on open.** Default: Do. Alternative: last-used mode per plan.
2. **Plan empty state.** Default: opening Plan on a plan with zero tracks shows an empty
   calendar and an obvious add-track path (see Plan). Alternative: force a setup wizard before
   any mode — rejected for thin alpha unless dogfooding stalls on empty grids.
3. **Whether Do ever embeds a mini-calendar.** Default: not in alpha. Alternative: a one-track
   strip under Now — only if players cannot tell current-cycle prominence without it.
