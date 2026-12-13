# Plan / Do / Review — UI draft (seed)

Draft only. Seeds later UI work (web and other clients). It does **not** decide abstract UX;
that lives in [plan-screen.md](plan-screen.md), [do-screen.md](do-screen.md),
[review-screen.md](review-screen.md), and [plan-modes.md](plan-modes.md).

Device proportions and input capabilities change how the same UX maps to a screen. Prefer
tokens in [site/tokens.css](../../site/tokens.css). Full visual system stays later UI work.
Notes collected 2026-12-13 from early Plan / Review drafting.

## Plan: mapping the spatial calendar

UX requires two abstract axes (tracks × time) and an unscheduled pool on the same mode. How
those axes meet the viewport is UI.

### Axis orientation candidates

- **Time across, tracks down.** Time horizontal, tracks vertical; scroll along time; sticky
  “now” gutter so the current cut stays findable.
- **Time down, tracks across.** Time vertical (closer kinship with Do’s column), tracks as
  horizontal strips — weaker “calendar” reading, easier shared chrome with Do.

Try these against real devices. Horizontal scrolling is often awkward on desktop; vertical
time may win there even if a phone prefers time-across. Do not bake one orientation into the
UX spec.

### Pool placement candidates

- **Under the grid** on the same screen.
- **Side strip** when width allows; under the grid when not.
- Geometry only — whether the calendar stays primary vs a full swap to a backlog list is a UX
  question on Plan (list-first risk), not settled here.

### Schematic (one possible mapping)

Illustrative only; not the required screen orientation.

```
            past cycles          current          future cycles
            ◄─────────────────── now ───────────────────►

  track …   [  cycle  ][  cycle  ][■ current ■][  cycle  ]
  …
  unscheduled pool
```

“Now” as a cut across tracks follows whichever axis carries time on that device.

### Other Plan UI seeds

- Empty tracks stay unlabelled (UX lock); the row/column is still a drop target for cycles.
- Current-cycle cells and the now cut read stronger than past/future; pool quieter than
  scheduled cells — with `--wt-*` tokens, no separate Plan palette.
- Schedule gesture (drag vs explicit control) has a UX experiment on Plan; pointer vs touch
  hit targets and drag thresholds are UI.
- Sparse stub: prefer a real grid over “list plus calendar widget” even when few cycles exist.
- Do not block a usable mapping behind landscape-only chrome.

## Review: mapping the thin retro

UX is outcome buckets per ended cycle (Finished / Cancelled / Still open), not Do’s bands. UI
can start as a simple stacked column per track; wider layouts may place tracks side by side.
Jump controls back to Plan cells are chrome, not a second calendar editor.

Visual seed: quieter than Do’s Now; still-open residue a step stronger than finished rows.

## Mode chrome (shared)

- Control shape (segmented control, tabs, …) is UI; labels stay **Plan / Do / Review**.
- Mode label contrast should not overpower the plan title (ink/rust from tokens).
- Do’s alpha band column and any later landscape hierarchy axis should stay compatible with
  Plan’s track order (same tracks, same scale reading) — see Do’s own landscape notes.
- Optional later: a one-track mini-calendar strip under Do’s Now if prominence cues are not
  enough; default for alpha is none (UX lean on [plan-modes.md](plan-modes.md)).

## Out of this draft

- New wire fields, track titles, evidence/pictures, scores.
- Replacing Plan / Do / Review UX decisions already locked in the sibling specs.
