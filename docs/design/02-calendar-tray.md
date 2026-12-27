# 02 · Calendar & Backlog Tray Contract

**Reference mockups:** `batch2a-v4-calendar-tray.png`, `batch3-settings-mobile-cal-tray.png`, `batch1-header-menu-toasts-v2.png`

## 1. Calendar Canvas (`web/src/scene/board.ts`)
- **Axes:** Vertical columns = tracks (coarse to fine, left-to-right); vertical axis = continuous infinite time (top-to-bottom); horizontal amber line = `Now`.
- **Blocks:** Duration-proportional white cycle cards with a neutral border, a 2px seam between back-to-back cycles, and a full-strength 4px Plan accent bar on the left, on recessed track surfaces; scale ticks on each track's own calendar boundaries, labelled in uniform micro-pills on a left-edge rail that cards never cover.
- **Multi-plan & shared scale:** Each track has its own column (never wrapped in Plan group containers). Tracks at the same scale sit side-by-side at equal width, each with its own tick rail.
- **Plans Menu (`[Plans ⌄]`):** Three distinct visibility states per Plan — **Show**, **Dim** (reduced opacity/contrast, non-competing), **Hide** (removed from canvas; **no strikethrough** on the `Hide` label).

## 2. `Now` Pill
- Always visible near the right viewport edge, centered on the `Now` polyline with no arrow while the line is in view.
- When the line would carry it past the top or bottom edge, it stops there, gains an elevated shadow, and shows a **chubby amber arrow SVG beside the pill** (never above or below) pointing to `Now`.
- Its label is as precise as the track under it: `Now · 07:02` on Days, `Now · 27 Dec` on Weeks, `Now · Dec 2026` on Months, `Now · Q4 2026` on Quarters, and `Now · 2026` when a quarter is too short to tell apart. The pill never shifts sideways on detach/reattach.
- Click/tap smoothly scrolls `Now` back into view.
- Overlaps track elements naturally — **zero reserved horizontal gutter**.

## 3. Backlog Tray
- **Desktop (`>= 1200px`):** Docked on the right rail (preserves full vertical time window).
- **Mobile (`< 768px`):** Right-edge pull-drawer sliding over dimmed Calendar via OS-safe thumb-zone handle.
- **Contents:** Dotted-paper background, gap-free search input, compact goal tree:
  - Linear goal sequences render flat (**no nested wrapper box**).
  - Non-tree `blocks` dependencies render as soft curved dashed Bezier arcs.
  - Creation uses a **single touch-safe anchored `+` popover** (no hover-only controls) with clear actions (`Add next in sequence`, `Add subgoal`, `Add standalone goal`).

## Forbidden / Do Not Invent
- No toolbar `"Jump to now"` button (replaced by the `Now` pill).
- No redundant per-track scale legend or `"Tracks"` section heading.
- No Plan group boxes wrapping multiple tracks.
- No hover-only action buttons in the Tray.
- No nested container box around linear goal sequences.
