# 04 · Cycle Review & Unified Modals Contract

**Reference mockups:** `batch2c-v4-focus-review.png`, `batch2b-v4-modals-editors.png`

## 1. Cycle Review (Separate View)
- **Navigation:** Context-aware **`← Back`** returns to whichever surface launched Review (`Calendar` or `Focus`), never hardcoding Focus.
- **Controls & Copy:**
  - Clickable goal state glyphs inline (no redundant `Mark done` button).
  - Inline Cycle Log CRUD (add, edit, delete entries).
  - Subgoal and subcycle drill-down.
  - Generous wrap-up notes editor + understated **`Edit cycle`** link.
  - Follow-up verb: **`Create follow-up…`** (no `Postpone` verb; no `Return to backlog`).
  - Completion action naturally bridges to planning the next cycle (`Close & plan next →`).

## 2. Goal Detail Modal
- **Parent Crumb:** Split button — clicking parent title navigates to parent; clicking adjacent chevron opens reparent/unlink menu.
- **Body Flow:** Vertical **`Description → Outcome`**.
- **Metadata:** Show **`Cycle`** and **`Due`** labels cleanly when populated.
- **Dependency Graph Links:** Distinct hierarchy for Subgoals, directional **`Blocked by`** / **`Blocks`** links, and **`Prev`** / **`Next`** sequence links (replacing generic external links).
- **Delete:** Bottom-left trash icon (Tier 1 instant delete + Undo toast).

## 3. Cycle Editor & Date/Time/DST Picker
- Compact calendar with scale-aware shortcuts + real time-picker UI.
- **DST Ambiguity:** Explicit offset/instance selector whenever a local wall-clock time occurs twice (fall-back) or is skipped (spring-forward).
- **Auto-propagation:** Editing Start, End, or Duration animates the dependent field subtly (soft highlight pulse, `250ms`) instead of showing prose explainer hints.

## 4. Plan / Track Editor
- Scoped strictly to the opened Plan (**no cross-plan switcher**).
- Includes **Plan accent color picker** and **bottom-left Delete plan** icon (Tier 2 cascading confirm).

## Forbidden / Do Not Invent
- No `"Edit …"` prefix in modal titles.
- No duplicate `"Done"` or `"Save"` buttons in modals.
- No cross-plan switcher inside Plan/Track Editor.
- No explainer text (`"Changes save automatically"`, `"Adjusting start shifts end"`, etc.).
