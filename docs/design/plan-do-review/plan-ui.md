# Plan UI (desktop locks)

Desktop mapping for Plan. Abstract UX: [plan.md](plan.md). Modes: [00-modes.md](00-modes.md).
Older orientation seeds: [ui-draft.md](ui-draft.md). Wire: [tracks-cycles-api.md](../tracks-cycles-api.md).

Decisions of 2026-12-13. These locks replace the open axis / pool-placement candidates in the UI
draft for **desktop** Plan. Mobile stays later.
Visual-structure amendments of 2026-12-14 (multi-plan interleaved tracks, quiet/omitted
containment cues, tray chrome, goal CRUD modal):
[web-client-visual-structure.md](../web-client-visual-structure.md).

## Calendar ground

- **Time down, tracks across.** Past above, future below (same time reading as Do).
- Each track has its own **time → pixels** scale: equal duration *in that track’s rhythm*
  occupies similar height (a one-week cycle on a week-scale track matches a one-day cycle on a
  day-scale track in vertical span).
- **Scroll** moves a shared Δt keyed off the **centered** scale; other columns move by the same
  Δt at different pixel speeds. Cross-track y-alignment of cycle bounds is not a goal except at
  the **centered moment**.
- **Now** is a per-track mark at the present instant on that track’s scale — not necessarily one
  horizontal line across columns.
- Navigation is load-bearing. Bind pan/drag, vertical and horizontal scroll (wheel, trackpad,
  scrollbar), arrow keys, Page Up / Page Down, and jump-to-now to the same viewport intents.
  Home / End may map to jump-to-now / jump-to-latest-future, or stay omitted if they fight the
  browser; jump-to-now remains required.
- Empty tracks stay **unlabelled**. Empty calendar: obvious **add-track** path (no setup wizard).

### Track column width

Not weighted by track order (scale). **Focus-weighted** width is an **experiment**: explicit
selected track vs track nearest viewport center vs equal widths until narrow. On a narrow
viewport, the focused track keeps a readable minimum; neighbors stay partially visible as peek.

## Backlog tray (not a bottom-of-timeline pool)

Unscheduled (and tray-resident) goals live on a **Backlog tray** over the calendar ground when
**Focus is closed** ([modes-ui.md](modes-ui.md)) — not “under” the last cycle (the timeline has
no bottom). **Add-goal** lives here. While Focus is open, the tray is **occluded**.

- Tray height is **adjustable**.
- Tray docks **top** or **bottom**; the player drags a **handle** to switch dock (and thus
  placement attention — below).
- Free-floating undocked tray is out of scope for this lock set.
- Goals on the tray are arranged **topologically** (see grammar below). Scheduling moves a goal
  from the tray into a cycle on the calendar. After placement, **tension** edges and track
  magnets guide what to place next (below).
- **Unfinished Business** cycles on the calendar are highlighted; **quest markers** point at
  off-screen UB elements ([modes-ui.md](modes-ui.md)).
- **Multi-plan (visual):** several plans may share one calendar scene as
  **context-tinted interleaved tracks**; containment diagonals stay quiet and are omitted by
  default when multiple plans are visible
  ([web-client-visual-structure.md](../web-client-visual-structure.md)).

## Goal graph grammar (tray)

Two abstract edge readings, one drawing convention:

| Relation | Direction on the tray | Drawing |
| --- | --- | --- |
| Parent → child (comprises) | Left → right | Explicit stem / brace into the child column |
| Blocker → blocked | Top → bottom | Collapsed to a **lineless vertical list** when it is a single pipeline among **siblings** (same parent); a **brace fork** when one blocker blocks several siblings |

- Collapse (lists and sibling forks) applies only among **siblings**. A dependency that crosses
  parent families is a **non-sibling** edge and must stay an **explicit** drawn edge.
- Parent still carries a dependency on the wire; the tray may omit drawing that edge when the
  comprises stem already shows the family.

### Worked sibling example

Under parent **P**, every listed goal has **P** as parent. **A1→A2→A3** and **α1→α2→α3** are
collapsed blocker lists. From **A3**, a **downward** fork blocks **B1** and **C1** (sibling
branch, not a deeper comprises level). **B1→B2** and **C1→C2** collapse again. A rightward stem
from **P** is comprises; a downward stem from **A3** is blocks.

## Tension and placement attention

After a goal is scheduled, draw tension involving that scheduled element when there is:

- an unscheduled **neighbor** in the graph sense that still belongs in the story, and/or
- a **scheduling conflict**: due vs cycle mismatch, or **blocked before blocker** (a blocked
  goal scheduled earlier than its blocker).

Tension edges anchor on the **scheduled** occupant (calendar side) as an endpoint.

**Attention (“what wants to be scheduled next”)** follows which **rim of the tray graph** faces
the calendar:

| Tray dock | Graph edge on the calendar | That rim is | Attention bias |
| --- | --- | --- | --- |
| Top | Bottom of the graph | Downstream (list tails / branch ends) | Close-out: last open in a sibling list, then open branch tails |
| Bottom | Top of the graph | Upstream (list heads / blockers) | Forward: next unblocked along what was just placed; parallel sibling roots stay available |

Tray height does not change attention mode. Camera position may refine attention later; dock
position is the alpha rule.

As connected goals are scheduled, tray goals **drift horizontally** toward tracks where those
neighbors already sit (rhyme with tracks, not identity). Conflicting magnets (experiment later):
need a quiet precedence so the tray does not jitter.

## Schedule control

Moving a goal from tray into a cycle is the primary schedule act (gesture onto a cell). Explicit
pickers remain allowed as a fallback when gesture is awkward. Unschedule returns the goal to the
tray.

## Experiments (panel)

- Track column **focus** definition and width policy (see above).
- Magnet precedence when several scheduled neighbors disagree on track.
- How loud tension is for parallel roots vs continuation of the last-placed chain.

## Out of this lock set

- Full visual polish (tokens-only visual system later).
- Mobile / portrait Plan mapping.
- Adopting a UI framework; input→intent wiring is an implementation concern.
- Focus / Review chrome beyond [modes-ui.md](modes-ui.md) and sibling UI locks.
