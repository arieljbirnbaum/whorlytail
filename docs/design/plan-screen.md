# Plan

The three plan views are **Plan**, **Do**, and **Review** — one short verb each. This document
is Plan: the structure-and-schedule view of one Whorlytail plan. Do is the execution column
([do-screen.md](do-screen.md)). Review is the thin look-back ([review-screen.md](review-screen.md)).
How the three share chrome, and how the spatial calendar reads across Plan and Do, is in
[plan-modes.md](plan-modes.md).

This is a UX spec, abstract over clients. It defines axes, regions, and acts. Each client maps
that layout onto its own screen. Alpha Plan is built around a **spatial calendar**: tracks ×
time (cycles), with goals placed into that grid. A list of goals with a calendar widget beside
it is the wrong shape. Wire for tracks, cycles, schedule, and dues is already
[tracks-cycles-api.md](tracks-cycles-api.md); this screen invents no new server fields.
Decisions of 2026-12-13 (thin alpha).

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
instants follow [time-zones.md](time-zones.md).

From that structure Plan draws:

- the **calendar**: tracks in display order along one axis, time along the other as cycle cells;
- which cycle on each track contains now (the current cycle), if any;
- which goals sit in which cell (scheduled into that cycle);
- an **unscheduled pool**: goals with no schedule, still reachable without leaving Plan;
- hierarchy cues from parent links and track order (scale), without inventing track titles
  (tracks have none on the wire).

Status language matches Do: finished for `completed`, cancelled for `cancelled`, in progress
for `inProgress`. Missed and overdue are display readings when the screen needs them; they are
not stored fields.

## Spatial calendar first

```
            past cycles          current          future cycles
            ◄─────────────────── now ───────────────────►

  track 0   [  cycle  ][  cycle  ][■ current ■][  cycle  ][  cycle  ]
  track 1   [  cycle  ][■ current ■][  cycle  ][  cycle  ]
  track 2   (empty — player adds cycles)
            …
  unscheduled pool (goals with no cycle yet)
```

- **Tracks** are rows (or columns on a rotated narrow layout — see below), in the plan’s track
  order. Order is scale hierarchy: earlier in the list is coarser or higher scale, later is
  finer. There is no track title field. Empty tracks stay **unlabelled** for now (no ordinal or
  id cue); the row is still a place to drop cycles.
- **Cycles** are the time cells on a track. Non-overlap is a core rule; the UI refuses or
  surfaces `cycleOverlap` rather than drawing stacked intervals on one track.
- **Schedule** places a goal into exactly one cell. Moving a goal between cells is
  `setSchedule` (or `unsetSchedule` into the pool). The track of a placement is the track that
  currently holds that cycle — never a separate schedule field.
- **Now** is a vertical cut across tracks (or horizontal, if time is vertical): each track’s
  current cycle, if it has one, is marked. Being out of cycle does not hide a goal; unscheduled
  goals live in the pool, and Do still shows them when actionable.

The calendar is the primary surface. Editing a goal’s text or links happens on or from a selected
goal without replacing the calendar with a full-screen form as the only mode.

## Axes and portrait

Do’s alpha layout is a single portrait column (time by actionability). Plan’s identity needs
**two axes** even in alpha: track × time. How those axes orient on a narrow screen, and where
the unscheduled pool sits, are experiments below. Landscape can widen cells and show more cycles
at once; it does not change the model. A client that cannot yet scroll two axes still must not
fall back to “list plus widget” as the designed shape — stub the grid first, even if sparse.

## Acts on this screen (alpha)

Enough to stub a playable Plan. Each act maps to existing commands; compositions may use `bulk`.

| Act | Effect |
| --- | --- |
| Add / edit / remove goal | Backlog commands already on the wire |
| Add / remove dependency; set / unset parent | Same; parent still carries a dependency edge |
| Add / reorder / remove track | `addTrack`, `moveTrack`, `removeTrack` (empty tracks only) |
| Add / resize / move / remove cycle | Cycle commands; interval edits refuse overlap |
| Schedule / unschedule | `setSchedule` / `unsetSchedule` (gesture vs control: experiment below) |
| Set / clear due | `setDue` / `unsetDue` on the selected goal |

How much status mutation Plan offers is an experiment below. Do remains the home for acting and
for punting ([do-screen.md](do-screen.md)); Plan does not re-specify punt. Dues without a
schedule are a Plan concern (where they show on the calendar), not a Review concern — see
experiments.

Creating the first track and first cycle is part of Plan’s empty state: `createPlan` ships zero
tracks, so a new plan’s calendar is empty until the player adds structure.

## Shared language with Do

- **Current cycle** means the same thing: the cycle on a track whose interval contains now.
- **Prominence of in-cycle work** on Do is a reading of schedule; on Plan the same fact is
  literal cell membership.
- **Bands** (Past / Now / Next / further) are Do’s layout. Plan does not re-band the calendar by
  actionability. A blocked goal scheduled into the current cycle still sits in that cell; Do
  decides whether it is actionable.
- **Signposts and detail budgets** are Do concerns. Plan may collapse distant cycle columns or
  dense cells into counts, but the primary compression is spatial (scroll / zoom of the grid),
  not band signposts.

## Visual pointers

Reuse [site/tokens.css](../../site/tokens.css) (`--wt-*`). No separate Plan palette. Current-cycle
cells and the now cut should read stronger than past/future cells; unscheduled pool quieter than
scheduled cells. Full web visual system waits on later UI work; tokens are enough for a stub.

## Out of scope for this thin alpha

- Pictures or completion evidence.
- Server-side “current cycle” or band computation.
- Track titles, calendar-level zone overrides, or new wire types.
- Landscape-only features that block a scrollable grid on portrait.
- Deep dependency-graph chrome beyond edges and parents needed to structure work.

## Experiments

Settled by trying them, not up front — same pattern as Do. The client offers every candidate
through an experiments panel (alpha / cheats; hidden in normal use). None of these is a new
wire field.

### Narrow-screen axis orientation

- **Time across, tracks down.** Time horizontal, tracks vertical, horizontal scroll through
  cycles, sticky now gutter. Pool placement is a separate experiment.
- **Time down, tracks across.** Time vertical (closer to Do’s column), tracks as horizontal
  strips — clearer kinship with Do, weaker calendar reading.

### Where unscheduled goals live

- **Pool under the grid.** Same screen; calendar stays primary.
- **Pool as a side strip.** Beside the grid when width allows; under it when not.
- **Swap toggle.** Calendar and backlog list trade the main surface (risks list-first habits).

### Status mutation on Plan

- **Structure first.** Schedule and backlog edits; status controls only if shared chrome already
  exposes them.
- **Full status.** `setState` available on Plan like Do.
- **Read-only status.** Plan never changes status; Do owns `setState`.

### Drag vs explicit schedule control

- **Explicit first.** “Place in cycle” / pickers until gestures are solid; drag optional later.
- **Both.** Drag onto a cell and an explicit control.
- **Drag only.** Placement is a drag (or equivalent pointer gesture).

### Dues without a schedule

Whether a due with no cycle placement appears on Plan (and how) is tried here, not on Review.

- **Pool only.** Unscheduled dues stay in the unscheduled pool with a due mark; no calendar cell.
- **Due tick on the time axis.** A mark on the now/time gutter or day without claiming a cycle
  cell (still one schedule slot max — this is display only).
- **Omit due chrome until scheduled.** Due is editable on the goal, but the calendar ignores it
  until the goal has a cycle.

## Locked for now

- **Empty track labelling.** Leave empty: no ordinal, id fragment, or client-only nickname.
  Tracks have no title on the wire.
