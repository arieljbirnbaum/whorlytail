# 02 · Calendar & Backlog Tray Contract

**Reference mockups:** `batch2a-v4-calendar-tray.png`, `batch3-settings-mobile-cal-tray.png`, `batch1-header-menu-toasts-v2.png`

## 1. Calendar Canvas (`web/src/scene/board.ts`)
- **Axes:** Vertical columns = tracks (coarse to fine, left-to-right); vertical axis = continuous infinite time (top-to-bottom); horizontal amber line = `Now`.
- **Blocks:** Duration-proportional white cycle cards with a neutral border, a 2px seam between back-to-back cycles, and a full-strength 4px Plan accent bar on the left, on recessed track surfaces; a graduated ruler on a left-edge rail that cards never cover, with major, standard, and minor ticks on each track's own calendar boundaries (see [web-client-architecture.md](web-client-architecture.md)).
- **Multi-plan & shared scale:** Each track has its own column (never wrapped in Plan group containers). Tracks at the same scale sit side-by-side at equal width, each with its own tick rail.
- **Plans Menu (`[Plans ⌄]`):** Three distinct visibility states per Plan — **Show**, **Dim** (reduced opacity/contrast, non-competing), **Hide** (removed from canvas; **no strikethrough** on the `Hide` label). The active `Show` pill is filled with the Plan's accent and high-contrast text, `Dim` is a 15% wash of that accent, and `Hide` is a quiet neutral surface with muted ink.

## 2. `Now` Pill & `t₀` Caliper
- While any track is visible, it sits near the right viewport edge, centered on the `Now` polyline with no arrow while the line is in view.
- When the line would carry it past the top or bottom edge, it stops there, gains an elevated shadow, and shows a **chubby amber arrow SVG beside the pill** (never above or below) pointing to `Now`.
- Its label is as precise as the track under it: `Now · 07:02` on Days, `Now · 27 Dec` on Weeks, `Now · Dec 2026` on Months, `Now · Q4 2026` on Quarters, and `Now · 2026` when a quarter is too short to tell apart. The pill never shifts sideways on detach/reattach.
- Click/tap springs `Now` to the center line and **latches** it: the view then follows live time. Vertical pan opens the latch; horizontal pan and zoom keep it. There is no proximity auto-grab.
- With no visible tracks, the `Now` pill, the `t₀` pill, and the `t₀` crosshair are hidden.
- A neutral `t₀` pill on the center line shows the viewed time at the same precision as `Now`, adding the date when a clock time falls on another day (`25 Dec 14:20`).
- Two slate jaws flank it. They stand `6px` open while unlatched and close flush onto `Now` in `140ms` when it latches.
- A grey `t₀` crosshair, a line between `[ ]` jaws at 22% ink opacity, lies over the cycle cards and beneath the solid amber `Now` line. It ignores the pointer and hides while latched.
- `Now` rides over the `t₀` pill, so it is always tappable. Neither fades near the other.
- **Accessibility:** `Now` is a button whose description says whether the view follows live time, and changes are announced politely. `Enter`/`Space` latches; `Escape` releases. With `prefers-reduced-motion: reduce`, the view and the jaws move without animation.
- Overlaps track elements naturally — **zero reserved horizontal gutter**.

## 3. Backlog Tray
- **Desktop (`>= 1200px`):** Docked on the right rail (preserves full vertical time window).
- **Mobile (`< 768px`):** Right-edge pull-drawer sliding over dimmed Calendar. The drawer and its scrim stay beneath the top bar, and the drawer leaves room on its left for the pull-tab.
- **Pull-tab:** One pull-tab on the tray's left edge opens and closes it and moves with the tray as it slides or resizes.
- **Contents:** Dotted-paper background, gap-free search input, borderless goal outliner:
  - The outliner follows a 28px dot grid (`--wt-grid-step`) at 10% ink that scrolls with its rows. Dots sit on the row boundaries, so each line of text falls between them. Plan section headers, goal rows, `New goal` rows, and the mini-bar are 28px tall, and sections are 28px apart.
  - Each nesting level indents 28px, and status glyphs sit on the dot columns. A soft `--wt-guide-line` containment guide drops from an expanded parent's glyph and turns into each independent direct child, treating a sequence of children as one child at its first step. The guide ends at the last such child.
  - Goals are grouped under a collapsible header for each visible Plan, and each section ends with a `New goal` row for that Plan.
  - A goal row holds a status glyph and its title. Parents and Plan headers put the disclosure chevron after the title.
  - Linear goal sequences render flat (**no nested wrapper box**), with a darker `--wt-sequence-line` downward arrow from each step into the next, passing any subgoals between them.
  - Non-tree `blocks` dependencies render as soft curved dashed Bezier arcs beside the ends of their titles, or past a parent's chevron, while a goal is selected or focused. The goals connected to the selected one take a soft spark wash. Edges between a goal and its ancestors draw no arc.
- **Editing:** Clicking or tapping a row selects it and edits its title in place. Leaving the row saves the title.
  - `Enter` adds the next goal in the sequence and focuses it.
  - `Tab` nests the goal under the sibling above it and drops any `blocks` edge between the goal and its new ancestors in the same edit.
  - `Shift+Tab` promotes the goal one level and drops the edge that tied it to its former parent.
  - Nesting or promoting a goal takes it out of its sequence in the same edit. When the goal sat between two steps, those steps join directly. Other `blocks` edges of the goal stay.
  - `Backspace` on an empty title removes a goal without subgoals and moves to the end of the previous row.
  - `ArrowUp` and `ArrowDown` move between visible rows and save the title being edited.
  - An icon mini-bar beneath the edited row offers outdent and indent as stemmed arrows and the next goal as a plus for touch.
  - A new goal is saved once it has a title and is dropped if left empty.

Sequences are a display heuristic of the Backlog tray and have no separate stored or server representation. The tray considers `blocks` edges between sibling goals of the same plan, excluding child-to-parent edges, in goal order. Each goal joins at most one predecessor and one successor; remaining edges are drawn as arcs. Adding the next goal in a sequence creates a sibling and inserts it directly after the selected goal: the new goal is blocked by the selected goal and, when the selected goal had a successor, blocks that successor in place of the selected goal.

## Forbidden / Do Not Invent
- No fade or auto-latch when `Now` nears the center line.
- No toolbar `"Jump to now"` button (replaced by the `Now` pill).
- No redundant per-track scale legend or `"Tracks"` section heading.
- No Plan group boxes wrapping multiple tracks.
- No hover-only action buttons in the Tray.
- No nested container box around linear goal sequences.
