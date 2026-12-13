# Plan, Do, and Review

One open Whorlytail plan has three **readings**: **Plan**, **Do**, and **Review**. Each name is
a short verb. Specs: [plan.md](plan.md), [do.md](do.md), [review.md](review.md). Wire:
[tracks-cycles-api.md](../tracks-cycles-api.md). Desktop shell locks: [modes-ui.md](modes-ui.md).
Surface locks: [plan-ui.md](plan-ui.md), [do-ui.md](do-ui.md), [review-ui.md](review-ui.md).
Older device seeds: [ui-draft.md](ui-draft.md).

This note is mode **meaning** and how the spatial calendar shows up across Plan and Do. It does
not replace those specs.
Decisions of 2026-12-13 (thin alpha); shell reframed the same day — no three-way mode selector
([modes-ui.md](modes-ui.md)).

## Shell chrome (desktop)

- The signed-in shell keeps session and plan list as they are. Opening a plan shows that plan’s
  calendar and backlog.
- **Plan vs Do** is **Focus panel closed vs open**, not a three-tab Plan / Do / Review control.
  Labels in copy remain Plan / Do / Review for the readings; Review is opened **per cycle**.
- Toggling Focus does not change plan, version, or pending overlay. The same visible plan copy
  feeds every reading.
- **Default:** last-used Focus state for that plan (**local**). If none yet, **Focus open** (Do).
- Details: [modes-ui.md](modes-ui.md).

## Same model, different reading

| Reading | Job | Primary surface |
| --- | --- | --- |
| Plan | Structure and schedule | Full calendar + Backlog tray ([plan-ui.md](plan-ui.md)) |
| Do | Act on what is open now | Focus panel + left chronometer ([do-ui.md](do-ui.md)) |
| Review | Look back on **one ended cycle** | That cycle’s retro ([review-ui.md](review-ui.md)) |

Nothing is filtered out of the plan data by reading. Compression and emphasis change. A goal
scheduled into a cycle is a cell occupant on Plan, a prominence cue on Do, and (once that cycle
has ended) a retro row on Review.

## Spatial calendar across Plan and Do

The spatial calendar is Whorlytail’s identity versus list-first planners. It is **first-class
on Plan**. Do does not reimplement the full grid in alpha.

- **Plan** (Focus closed): tracks × time; schedule from the Backlog tray; UB cycles highlighted
  with quest markers for off-screen targets ([plan-ui.md](plan-ui.md), [modes-ui.md](modes-ui.md)).
- **Do** (Focus open): band reading; calendar collapses to a **left chronometer strip**; Focus
  panel from the right; tray occluded; **Unfinished Business band** with priority over Now;
  in-row follow of graph neighbors ([do-ui.md](do-ui.md)).
- **Review:** view of one cycle, entered from Plan or from the Do UB band. Not a peer tab.
  Jump back to that cycle on Plan is welcome ([review-ui.md](review-ui.md)).

If a later Do layout adds a hierarchy axis beside the bands, that axis should stay compatible
with Plan’s track order and tray grammar — same tracks, same scale reading — rather than
inventing a parallel taxonomy.

## Locked

- **Focus open/closed** = Do / Plan; no Plan / Do / Review selector.
- **Default Focus:** last-used local per plan; first open → Focus open.
- **Plan empty state:** empty calendar with an obvious add-track path. No setup wizard.
- **Review** always has a cycle; UB via Plan markers or Do band.

## Deferred

- Mobile mappings for the Focus continuum.
- Optional Do hierarchy axis beside bands (must rhyme with Plan tray grammar if added).
- Exact Focus toggle widget (experiments under Settings).
