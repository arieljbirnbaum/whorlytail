# Shell / mode chrome (desktop locks)

Desktop chrome for opening a plan. Meaning of Plan / Do / Review readings:
[00-modes.md](00-modes.md). Surface locks: [plan-ui.md](plan-ui.md), [do-ui.md](do-ui.md),
[review-ui.md](review-ui.md).

Decisions of 2026-12-13 (reframed the same day: no three-way mode selector).

## Plan vs Focus (not Plan / Do / Review tabs)

There is **no** single segmented control that switches Plan / Do / Review as three peer modes.

| State | Meaning |
| --- | --- |
| **Focus closed** | Planning UI: full calendar ground + **Backlog tray** (goal topology, add-goal) |
| **Focus open** | Execution UI: calendar collapsed to **left chronometer strip** + **Focus panel** from the right (Do bands) |

**Do** in product language = Focus open. **Plan** = Focus closed. Toggling Focus is the
Plan ↔ Do switch.

**Review** is **not** a peer mode in that toggle. It is a **view of / action on a cycle**
(opened from Plan or from Unfinished Business on Focus). While a cycle review is open, chrome
names that cycle; closing review returns to Focus closed or open as kept.

## Focus and the Backlog tray

**Focus open occludes the Backlog tray.** The chronometer strip remains. Full topology and
add-goal live on the tray under Focus closed (planning).

Local graph needs while acting are met **in-row** on Focus goals: follow blocker / blocked /
parent / child edges from the goal itself to neighbors (and back). No tray-peek-while-Focus
experiment — not needed if in-row follow works.

## Unfinished Business in chrome

- **Focus closed (Plan):** highlight UB cycles on the calendar; **quest markers** point at
  off-screen UB elements.
- **Focus open (Do):** an **Unfinished Business band** with priority over Now; activating opens
  that cycle’s Review (or the relevant cycle if several — keep selection rules simple: strongest
  / chosen marker).

There is **no** “Review mode with no cycle” landing list. UB is reached from Plan markers or the
Do band; Review always has a cycle.

## Selection and memory

- **Keep** the selected Review cycle (and Plan focus cues) across Focus open/close.
- **Last-used Focus state** (open vs closed) is stored **locally** per plan. First open of an
  **empty** plan (no tracks yet): **Focus closed** so calendar setup is the ground
  ([web-client-visual-structure.md](../web-client-visual-structure.md)). Once structure exists,
  last-used Focus applies (including Focus open when that was last used).
- Control **shape** and **placement** for the Focus toggle (and related chrome) are
  **experiments**. Plan title vs toggle contrast likewise — try with those experiments.
- **Experiments / Settings:** experiment controls live with **Settings**, not as a random
  toolbar ghost on the plan detail (migrate the current Do experiments affordance there).
- **Add-goal** lives on the **Backlog tray** (Focus closed).

## Locked

- No Plan / Do / Review selector; Focus open/closed + per-cycle Review.
- Focus occludes Backlog tray; in-row neighbor follow on Focus goals.
- UB: Plan markers / quests; Do band over Now.
- Last-used Focus state local; empty plan first open → Focus closed.
- Experiments under Settings; add-goal on tray.

## Out of this lock set

- Exact Focus toggle widget and toolbar layout (experiments).
- Mobile shell.
- Visual polish of quest markers.
