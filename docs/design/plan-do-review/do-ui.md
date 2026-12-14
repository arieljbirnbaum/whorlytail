# Do UI (desktop locks)

Desktop mapping for Do. Abstract UX: [do.md](do.md). Modes: [00-modes.md](00-modes.md).
Plan / Review desktop locks: [plan-ui.md](plan-ui.md), [review-ui.md](review-ui.md).
Older seeds: [ui-draft.md](ui-draft.md).

Decisions of 2026-12-13 (aligned with Plan tray/calendar and single-cycle Review).
Visual-structure amendments of 2026-12-14: [web-client-visual-structure.md](../web-client-visual-structure.md)
(UB includes overdue goals; Focus depth is a selection-tracking dialog; punt prominence on UB /
Review Unfinished; empty-plan Focus defaults).

## Layout continuum with Plan

Do is **Focus open** ([modes-ui.md](modes-ui.md)). It does not replace the spatial calendar; it
**compresses** it.

- The **Focus panel** is the primary working surface and **slides in from the right**.
- The Plan calendar **collapses to a strip along the left**: a **chronometer**, not a second
  editor. It shows visually how much time remains in each track’s **current** cycle (per-track
  wells in track order; focus-weighted width may follow Plan’s track-width experiment).
- The **Backlog tray is occluded** while Focus is open. Graph neighbors are reached **in-row**
  from a goal (follow blocker / blocked / parent / child edges to neighbors and back).
- Tracks with **no** current cycle: empty well or omit — no fake timer.
- Narrow desktop: strip may shrink to sparklines; keep neighbor peek when possible.
- Focus closed ↔ open is this continuum (full board + tray ↔ strip + Focus panel).

Unfinished Business does **not** hijack the chronometer. UB is its own **band** on Focus (below).

## Band column

- One column inside the Focus panel; **past above, future below**; open **anchored on Now**
  unless Unfinished Business is present (then UB band takes priority for attention).
- Bands: **Unfinished Business** (when any UB cycle or overdue goal exists) / Past / Now / Next /
  further. UB holds **Reviewable cycle entries** (activate → that cycle’s Review) and
  **overdue goal rows** (act/scan; prominent punt). Other bands follow [do.md](do.md).
- Presentation debt to fix in implementation: scroll/viewport trains on Now (or UB when present),
  not on a tall Past stack.
- Navigation intents shared with Plan where they apply: pan/scroll as appropriate in the panel,
  arrow keys, Page Up / Page Down, jump-to-now.
- **In-row neighbor follow:** from a goal, open/ hop to graph neighbors without the tray.

## Unfinished Business (priority over Now)

If any cycle is **Unfinished Business** ([review-ui.md](review-ui.md)) **or** any goal is
**overdue**, Focus shows an **Unfinished Business band** that **takes priority over Now** for
attention. Cycle entries open that cycle’s Review (no Review landing without a cycle). Overdue
goals are ordinary act/scan rows with prominent punt. Now bands remain available underneath.

## Calendar context on rows

Keep light cues already implied by UX: current-cycle prominence, quiet out-of-cycle, Now heading
may name current-cycle count. The **left strip** is the main calendar context for alpha.

## Punt

Punting belongs on Focus (Do). Desktop alpha: **explicit punt control** on eligible rows (shared
intent with Review residue). Drag-along-the-time-axis may come later; not required to ship the
control.

## Notes and logs (model)

Distinct from Review’s **cycle outcome** free text (which participates in “cycle finished”).

| Surface | Shape | Where |
| --- | --- | --- |
| **Goal outcome** | Free text on the goal | Editable on Focus as soon as the player is done with the goal; also on Review |
| **Cycle remarks** | **Timestamped log entries** on the cycle | Writable on Focus (and readable on Review as context). **Not** the cycle outcome field |
| **Cycle outcome** | Free text on the cycle | Review’s close-out note; saving it is required (with all goals finished) to finish the cycle |

Cycle remarks must not be the same field as cycle outcome: otherwise Review would look
prematurely done and remarks would lack a durable anchor. Backend/DB: goal outcome text; cycle
outcome text; cycle remark log (append-only entries with timestamps). Ship with implementation.

## Experiments

Detail budget, past window, finished-parent placement, band order — under **Settings**
([modes-ui.md](modes-ui.md)). Chronometer strip density may join that panel later.

## Locked

- Focus panel from the **right**; calendar **left chronometer strip**; **tray occluded**.
- In-row neighbor follow (no tray-peek experiment).
- **UB band**, priority over Now; cycle entries → Review; overdue goals in-band.
- Explicit **punt** on desktop (prominent on UB overdue / Review Unfinished; otherwise in `⋯`).
- **Goal outcomes** on Focus; **cycle remarks** as timestamped log (≠ cycle outcome).
- Past↑ / future↓; jump-to-now; train opening viewport on Now (or UB).
- Depth editing: selection-tracking **dialog** (see
  [web-client-visual-structure.md](../web-client-visual-structure.md)).

## Out of this lock set

- Full Plan grid reimplemented inside Focus.
- Replacing chronometer with ended-cycle UB content.
- Mobile Focus mapping.
- Drag-only punt without an explicit control.
