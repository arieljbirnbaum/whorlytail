# Plan

The three plan views are **Plan**, **Do**, and **Review** — one short verb each. This document
is Plan: the structure-and-schedule view of one Whorlytail plan. Do is the execution view
([do.md](do.md)). Review is the thin look-back ([review.md](review.md)).
How the three share chrome, and how the spatial calendar reads across Plan and Do, is in
[00-modes.md](00-modes.md).

This is a UX spec, abstract over clients. It defines regions, readings, and acts — not which
screen axis is horizontal, scroll direction, or portrait vs landscape. Those mappings depend on
device proportions and input; desktop locks live in [plan-ui.md](plan-ui.md), with older seeds in
[ui-draft.md](ui-draft.md).
Alpha Plan is built around a **spatial calendar**: tracks × time (cycles), with goals placed into
that structure from a topological **Backlog tray**. A list of goals with a calendar widget beside
it is the wrong shape. Wire for tracks, cycles, schedule, and dues is already
[tracks-cycles-api.md](../tracks-cycles-api.md); this screen invents no new server fields.
Decisions of 2026-12-13 (thin alpha); desktop tray / graph / dock locks the same day
([plan-ui.md](plan-ui.md)).

## What the screen is for

Plan is where the player shapes the work so Do can reward honest structure:

- create and edit goals (title, description);
- state dependencies and parent links;
- add and order tracks; add and bound cycles;
- schedule a goal into a cycle; set or clear a due;
- see the whole plan as tracks across time, not only as a backlog list.

Do still owns acting (status changes that move work through Now) and punting. Plan owns
placement and structure. The same plan data backs both; the readings differ.

The person using the screen is the player.

## What the screen reads

The same plan structure Do reads: goals with status `needsAction`, `inProgress`, `completed`,
or `cancelled`; acyclic `blocks`; parent links; ordered tracks; cycles with
`[startTime, endTime)` intervals; partial schedule (goal → one cycle); partial dues. Zones and
instants follow [time-zones.md](../time-zones.md).

From that structure Plan draws:

- the **calendar**: tracks in display order on one abstract axis, time on the other as cycle
  intervals;
- which cycle on each track contains now (the current cycle), if any;
- which goals sit in which cycle (scheduled);
- a **Backlog tray**: unscheduled goals (and tray-resident topology) when Focus is closed —
  desktop chrome in [plan-ui.md](plan-ui.md), [modes-ui.md](modes-ui.md);
- hierarchy cues from parent links and track order (scale), without inventing track titles
  (tracks have none on the wire).

Status language matches Do: finished for `completed`, cancelled for `cancelled`, in progress
for `inProgress`. Missed and overdue are display readings when the screen needs them; they are
not stored fields.

## Spatial calendar first

```
  tracks × time (cycles); now marked per track on that track’s scale

  track …   … past … | now | … future …
  …
  Backlog tray (topology; docks over the calendar when Focus closed — see plan-ui.md)
```

- **Tracks** follow the plan’s track order. Order is scale hierarchy: earlier in the list is
  coarser or higher scale, later is finer. There is no track title field. Empty tracks stay
  **unlabelled** for now; they remain places to add cycles.
- **Cycles** are intervals on a track. Non-overlap is a core rule; the UI refuses or surfaces
  `cycleOverlap` rather than stacking intervals on one track. Vertical size follows each track’s
  own time scale ([plan-ui.md](plan-ui.md)); cycles are not a uniform row grid.
- **Schedule** places a goal into exactly one cycle. Moving a goal between cycles is
  `setSchedule` (or `unsetSchedule` back to the tray). The track of a placement is the track that
  currently holds that cycle — never a separate schedule field.
- **Now** is marked on each track at the present instant on that track’s scale. It need not be
  one horizontal line across columns. Being out of cycle does not hide a goal; unscheduled goals
  live on the **tray**, and Do still shows them when actionable.

The calendar is the primary ground. Goals are structured on the tray and slotted into cycles; the
tray is operation chrome over that ground, not a second list-first home. Editing a goal’s text or
links happens on or from a selected goal without replacing the calendar with a full-screen form as
the only mode. Desktop mapping of axes, tray dock, graph grammar, and placement attention:
[plan-ui.md](plan-ui.md).

Plan needs **two axes** (track × time) even when Do’s alpha reading is a single band column. A
stub must not fall back to “list plus widget” as the designed shape.

## Acts on this screen (alpha)

Enough to stub a playable Plan. Each act maps to existing commands; compositions may use `bulk`.

| Act | Effect |
| --- | --- |
| Add / edit / remove goal | Backlog commands already on the wire |
| Add / remove dependency; set / unset parent | Same; parent still carries a dependency edge |
| Add / reorder / remove track | `addTrack`, `moveTrack`, `removeTrack` (empty tracks only) |
| Add / resize / move / remove cycle | Cycle commands; interval edits refuse overlap |
| Schedule / unschedule | `setSchedule` / `unsetSchedule` (tray → cycle; see [plan-ui.md](plan-ui.md)) |
| Set / clear due | `setDue` / `unsetDue` on the selected goal |

How much status mutation Plan offers is an experiment below. Do remains the home for acting and
for punting ([do.md](do.md)); Plan does not re-specify punt. Dues without a
schedule are a Plan concern (whether and how they appear beside the calendar), not a Review
concern — see experiments.

Creating the first track and first cycle is part of Plan’s empty state: `createPlan` ships zero
tracks, so a new plan’s calendar is empty until the player adds structure. The empty calendar
shows an **obvious add-track path** — no setup wizard before Plan (or other modes) is usable.

## Shared language with Do

- **Current cycle** means the same thing: the cycle on a track whose interval contains now.
- **Prominence of in-cycle work** on Do is a reading of schedule; on Plan the same fact is
  literal cell membership.
- **Bands** (Past / Now / Next / further) are Do’s layout. Plan does not re-band the calendar by
  actionability. A blocked goal scheduled into the current cycle still sits in that cell; Do
  decides whether it is actionable.
- **Signposts and detail budgets** are Do concerns. Plan’s primary compression is of the
  calendar (how much of the track × time structure is open at once), not band signposts.

## Out of scope for this thin alpha

- Pictures or completion evidence.
- Server-side “current cycle” or band computation.
- Track titles, calendar-level zone overrides, or new wire types.
- Device-specific layout beyond the desktop locks in [plan-ui.md](plan-ui.md) (mobile later).
- Deep dependency-graph chrome beyond the tray grammar in [plan-ui.md](plan-ui.md).

## Experiments

Settled by trying them, not up front — same pattern as Do. The client offers every candidate
through an experiments panel (alpha / cheats; hidden in normal use). None of these is a new
wire field. Desktop viewport / tray locks are in [plan-ui.md](plan-ui.md); further seeds remain
in [ui-draft.md](ui-draft.md).

### Calendar stays primary vs list swap

Desktop lock: calendar ground + Backlog tray when Focus closed ([plan-ui.md](plan-ui.md),
[modes-ui.md](modes-ui.md)); no swap that makes a backlog list the main surface. Older candidates
remain historical only.

### Status mutation on Plan

- **Structure first.** Schedule and backlog edits; status controls only if shared chrome already
  exposes them.
- **Full status.** `setState` available on Plan like Do.
- **Read-only status.** Plan never changes status; Do owns `setState`.

### Schedule control shape

Desktop lock: tray → cycle gesture is primary; explicit pickers allowed as fallback
([plan-ui.md](plan-ui.md)).

### Dues without a schedule

Whether a due with no cycle placement appears on Plan (and how) is tried here, not on Review.

- **Tray only.** Unscheduled dues stay on the tray with a due mark; no calendar cell.
- **Mark on the time axis.** A display mark on the time reading without claiming a cycle cell
  (still one schedule slot max).
- **Omit due chrome until scheduled.** Due is editable on the goal, but the calendar ignores it
  until the goal has a cycle.

## Locked for now

- **Empty track labelling.** Leave empty: no ordinal, id fragment, or client-only nickname.
  Tracks have no title on the wire.
