# 03 · Focus Mode & Calendar-as-Chronograph Contract

**Reference mockups:** `batch2c-v5-focus-chronograph.png`, `chronograph-fisheye-peek.png`, `chronograph-mobile-drawers.png`

## 1. Three-Column Symmetry
Desktop and mobile share the exact same spatial mental model: **`Chronograph (left) | Focus Stream (center) | Cycle Log (right)`**.

## 2. Left — Evaporating-Fluid Calendar-as-Chronograph
- **Morph:** Switching `Calendar ↔ Focus` morphs the same live `<canvas>` (`board.ts`) smoothly between full Calendar and the left-tucked Chronograph (`260ms cubic-bezier(0.22, 1, 0.36, 1)`; instant under `prefers-reduced-motion`).
- **Fluid metaphor:** Active cycles render as Plan-colored fluid vessels draining downward below the horizontal amber `Now` meniscus so **remaining time** stands out; elapsed upper portion evaporates to a faint tint; past/future cycles fade; unfinished past cycles remain visibly flagged in coral (`--wt-danger`).
- **Perspective-weighted track taper (Desktop resting):**
  - Innermost active tracks (`Hour`, `Day`) sit widest and crisp beside Focus.
  - Coarser tracks (`Sprint`, `Week`, `Month`) taper progressively thinner leftward (`w_i = max(w_min, w_max * r^d)` where `d` is distance from innermost track).
  - When space is tight (e.g. Cycle Log open), leftmost tracks spill gently off the left edge (`‹ Month`).
- **Progressive Pull-Out Peek:**
  - Dragging right (or tapping/pulling the Chronograph handle) operates in two continuous phases:
    1. **Phase 1 (Slide-in):** Slides any off-screen leftmost tracks onto the viewport.
    2. **Phase 2 (Focal shift):** Continuing right shifts focal weight leftward so `Month`, `Week`, and `Sprint` smoothly widen to full readable cards over the dimmed Focus stream.
  - Releasing below snap threshold returns to resting taper; tapping scrim or handle snaps shut.
- **Mobile (`< 768px`) resting sliver:** Shows a **true horizontal sliver** of the innermost track(s) on their real vertical time axes (never stacked vertically) + OS-safe thumb handle with a coral pip when an off-screen track has unfinished work.

## 3. Center — Vertical Focus Stream
- Strictly vertical order: **`Finished → Unfinished → Now → Next → Later`**.
- **Initial scroll anchor priority:**
  1. `Unfinished` (if any unfinished past items exist)
  2. `Now` (else)
  3. `Next` (else)
  4. `Later` (else)
  - `Finished` items sit cleanly above the initial anchor (reachable by scrolling up).
- **Empty Focus:** Quiet neutral card (`Nothing scheduled right now`) + Pattern A **Amber Spark Beacon** on `Calendar` in the top bar; Chronograph and Cycle Log remain live.

## 4. Right — Cycle Log
- **Desktop (`>= 1200px`):** Docked open on right rail, collapsible via `»`. Active cycle pre-selected; auto-stamped note capture.
- **Mobile (`< 768px`):** Symmetric right-edge pull-drawer via OS-safe handle (with entry count) + bottom-right `Quick log` pill that opens the drawer with the active cycle selected and note composer focused.

## Forbidden / Do Not Invent
- Never stack parallel Chronograph tracks vertically on mobile or desktop.
- Never place `Now`, `Next`, and `Later` side-by-side horizontally.
- Never rely solely on screen-edge swipes that conflict with iOS/Android back gestures.
