# 00 · Hard Invariants (MUST / NEVER)

Every contributor and CI check enforces these non-negotiable laws across Whorlytail Alpha 1.

## Spelling & Brand
- **MUST** always spell **Whorlytail** as one word.
- **MUST** source all brand emblems, wordmarks, and UI icons from the closed SVG registry (`icons.svg` / `icons.ts`).
- **NEVER** render raw Unicode dropdown triangles (`▾`, `▼`, `▸`, `►`, `⌄`) in UI controls.

## Tokens & Color Semantics
- **MUST** reference semantic CSS custom properties from `tokens.css` (`--wt-*`).
- **NEVER** hardcode hex/rgb/hsl color literals in component CSS or TSX outside `tokens.css`.
- **MUST** ship all three themes (`peacock` default, `bamboo`, `cobalt`) via `[data-theme]` on `:root`.
- **NEVER** use red (`--wt-danger`) for primary CTAs; reserve red strictly for overdue/unfinished alerts, sync errors, and destructive actions.
- **MUST** assign accent colors to **Plans**, never independently per track; tracks and cycles inherit their Plan's accent.

## Spatial Axes & Layout
- **MUST** render Calendar and Chronograph tracks as **vertical columns side-by-side (left-to-right)** with **time running vertically (top-to-bottom)** and the **`Now` polyline running horizontally**.
- **NEVER** stack parallel tracks vertically on any viewport (including mobile resting slivers).
- **NEVER** reserve a dedicated horizontal gutter for the `Now` pill; it naturally overlaps track elements beneath it.
- **MUST** keep the global top bar visible and unoccluded in every context (`z-index` mathematically above modal scrims and drawers). At `max-height: 500px` its collapsed corner mark, one tap from the full bar, satisfies this.

## Interaction & Copy Grammar
- **MUST** auto-save all edits immediately across Goal, Cycle, Plan/Track, and Settings modals, backed by global Undo/Redo (`↩` / `↪`).
- **NEVER** place a `"Save"` or duplicate `"Done"` button in an auto-save modal.
- **NEVER** include vibe-code explainer prose in modals or toolbars (e.g. `"Changes save automatically"`, `"Autosaves · Undo reverts"`, instructional helper paragraphs).
- **NEVER** add throwaway empty-state CTA buttons (`+ Add first goal`, etc.); use quiet neutral copy + **Pattern A (Amber Spark Beacon)** on the real persistent control.
- **NEVER** reuse the off-screen `Now` chubby amber arrow for guidance cues, alerts, or menus.
- **MUST** standardize on **one rounded open SVG chevron** across every dropdown, collapsible node, and drawer handle.
- **MUST** use a two-tier destructive rule: instant delete + Undo toast for single Goals/Cycles; compact blast-radius confirmation modal for cascading Tracks/Plans.
