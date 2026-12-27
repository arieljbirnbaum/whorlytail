# 02 · Calendar & Backlog Tray Contract

**Reference mockups:** `batch2a-v4-calendar-tray.png`, `batch3-settings-mobile-cal-tray.png`, `batch1-header-menu-toasts-v2.png`

## 1. Calendar Canvas (`web/src/scene/board.ts`)
- **Axes:** Vertical columns = tracks (left-to-right); vertical axis = continuous infinite time (top-to-bottom); horizontal amber line = `Now`.
- **Blocks:** Duration-proportional white cycle cards with a neutral border and a full-strength 4px Plan accent bar on the left, on recessed track surfaces; scale ticks at each track's natural cadence in a left-edge rail that cards never cover.
- **Multi-plan & shared scale:** Each track has its own column (never wrapped in Plan group containers). Tracks at the same scale sit narrower side-by-side sharing one scale axis.
- **Plans Menu (`[Plans ⌄]`):** Three distinct visibility states per Plan — **Show**, **Dim** (reduced opacity/contrast, non-competing), **Hide** (removed from canvas; **no strikethrough** on the `Hide` label).

## 2. Off-Screen `Now` HUD Pill
- Appears only when the horizontal `Now` polyline scrolls above or below the visible canvas viewport.
- Renders `Now · HH:MM` pill + **chubby amber arrow SVG beside/after the pill** (never above or below) so vertical position never shifts on detach/reattach.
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
- No toolbar `"Jump to now"` button (replaced by `Now` HUD pill).
- No redundant per-track scale legend or `"Tracks"` section heading.
- No Plan group boxes wrapping multiple tracks.
- No hover-only action buttons in the Tray.
- No nested container box around linear goal sequences.
