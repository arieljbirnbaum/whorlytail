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
  finer. There is no track title field; the client may show a short ordinal or id fragment only
  if empty chrome confuses dogfooding.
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
**two axes** even in alpha: track × time. On a narrow screen:

- Prefer **time horizontal, tracks vertical**, with horizontal scroll through cycles and a sticky
  “now” gutter so the current cut stays findable.
- The unscheduled pool sits **below** the grid (or as a collapsible strip under it), not as a
  competing full-screen list that hides the calendar.

Landscape can widen cells and show more cycles at once; it does not change the model. A client
that cannot yet scroll two axes still must not fall back to “list plus widget” as the designed
shape — stub the grid first, even if sparse.

## Acts on this screen (alpha)

Enough to stub a playable Plan. Each act maps to existing commands; compositions may use `bulk`.

| Act | Effect |
| --- | --- |
| Add / edit / remove goal | Backlog commands already on the wire |
| Add / remove dependency; set / unset parent | Same; parent still carries a dependency edge |
| Add / reorder / remove track | `addTrack`, `moveTrack`, `removeTrack` (empty tracks only) |
| Add / resize / move / remove cycle | Cycle commands; interval edits refuse overlap |
| Schedule / unschedule | `setSchedule` / `unsetSchedule` via drag onto a cell or an explicit control |
| Set / clear due | `setDue` / `unsetDue` on the selected goal |

Status changes that mean “I am doing this now” or “this is finished” stay available if the
client already exposes them from Plan, but Do remains the home for those gestures. Punting is
specified on Do, not re-specified here.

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

## Open questions

Product choices that affect layout or the Plan/Do split. The bullet after each is the smaller
playable default used above; alternatives are listed so they stay easy to flip.

1. **Narrow-screen axis orientation.** Default: time horizontal, tracks vertical, pool below.
   Alternative: time vertical (closer to Do’s column) with tracks as horizontal strips — clearer
   kinship with Do, weaker “calendar” reading.
2. **Where unscheduled goals live.** Default: pool under the grid on the same screen.
   Alternative: a toggle that swaps calendar and backlog list (risks list-first habits).
3. **How much status mutation Plan offers.** Default: structure and schedule first; status
   controls optional if already shared chrome. Alternative: Plan read-only for status, Do-only
   for `setState`.
4. **Empty track labelling.** Default: ordinal or minimal id cue only. Alternative: client-only
   nickname not persisted (avoid until dogfooding proves need — no wire title).
5. **Drag vs explicit schedule control.** Default: both acceptable; stub may use explicit
   “place in cycle” before drag. Alternative: drag-only once gestures are solid.
