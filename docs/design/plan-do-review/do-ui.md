# Do UI (desktop locks)

Desktop mapping for Do. Abstract UX: [do.md](do.md). Modes: [00-modes.md](00-modes.md).
Plan / Review desktop locks: [plan-ui.md](plan-ui.md), [review-ui.md](review-ui.md).
Older seeds: [ui-draft.md](ui-draft.md).

Decisions of 2026-12-13 (aligned with Plan tray/calendar and single-cycle Review).

## Layout continuum with Plan

Do does not replace the spatial calendar; it **compresses** it.

- The **Do panel** is the primary working surface and **slides in from the right**.
- The Plan calendar **collapses to a strip along the left**: a **chronometer**, not a second
  editor. It shows visually how much time remains in each track’s **current** cycle (per-track
  wells in track order; focus-weighted width may follow Plan’s track-width experiment).
- Tracks with **no** current cycle: empty well or omit — no fake timer.
- Narrow desktop: strip may shrink to sparklines; keep neighbor peek when possible.
- Mode switch Plan ↔ Do is this continuum (full board ↔ strip + Do panel), not a hard cut to a
  list with no calendar identity.

Unfinished Business does **not** hijack the chronometer (different job: look-back on an ended
cycle). UB is a priority cue on the Do panel (below).

## Band column

- One column inside the Do panel; **past above, future below**; open **anchored on Now**.
- Bands: Past / Now / Next / further — same UX as [do.md](do.md).
- Presentation debt to fix in implementation: scroll/viewport trains on Now (and its signpost),
  not on a tall Past stack.
- Navigation intents shared with Plan where they apply: pan/scroll as appropriate in the panel,
  arrow keys, Page Up / Page Down, jump-to-now.

## Unfinished Business (priority over Now)

If any cycle is **Unfinished Business** ([review-ui.md](review-ui.md): ended, and not yet
finished — missing cycle outcome and/or unfinished scheduled goals), Do shows a **strong cue**
that **takes priority over Now** for attention (banner / leading callout). Activating it opens
that cycle’s Review (or the UB list if several). Now bands remain visible underneath; UB does
not remove them.

## Calendar context on rows

Keep light cues already implied by UX: current-cycle prominence, quiet out-of-cycle, Now heading
may name current-cycle count. The **left strip** is the main calendar context for alpha.

## Punt

Punting belongs on Do. Desktop alpha: **explicit punt control** on eligible rows (shared intent
with Review residue). Drag-along-the-time-axis may come later; not required to ship the control.

## Notes and logs (model)

Distinct from Review’s **cycle outcome** free text (which participates in “cycle finished”).

| Surface | Shape | Where |
| --- | --- | --- |
| **Goal outcome** | Free text on the goal | Editable on **Do** as soon as the player is done with the goal; also on Review |
| **Cycle remarks** | **Timestamped log entries** on the cycle | Writable on **Do** (and readable on Review as context). **Not** the cycle outcome field |
| **Cycle outcome** | Free text on the cycle | Review’s close-out note; saving it is required (with all goals finished) to finish the cycle |

Cycle remarks must not be the same field as cycle outcome: otherwise Review would look
prematurely done and remarks would lack a durable anchor. Backend/DB: goal outcome text; cycle
outcome text; cycle remark log (append-only entries with timestamps). Ship with implementation.

## Experiments

Same hidden panel as today for detail budget, past window, finished-parent placement, band order.
Optional later: chronometer strip density; whether multi-track wells always show or only
focused + peek.

## Locked

- Do panel from the **right**; calendar **left chronometer strip** (per-track current remaining).
- UB **strong cue, priority over Now**; opens Review for that cycle / UB list.
- Explicit **punt** on desktop.
- **Goal outcomes** on Do; **cycle remarks** as timestamped log (≠ cycle outcome).
- Past↑ / future↓; jump-to-now; train opening viewport on Now.

## Out of this lock set

- Full Plan grid reimplemented inside Do.
- Replacing chronometer with ended-cycle UB content.
- Mobile Do mapping.
- Drag-only punt without an explicit control.
