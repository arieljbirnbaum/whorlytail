# Plan / Do / Review — UI draft (seed)

Draft only. Seeds later UI work (web and other clients). It does **not** decide abstract UX;
that lives in [plan.md](plan.md), [do.md](do.md), [review.md](review.md), and [00-modes.md](00-modes.md).

Device proportions and input capabilities change how the same UX maps to a screen. Prefer
tokens in [site/tokens.css](../../../site/tokens.css). Full visual system stays later UI work.
Notes collected 2026-12-13 from Plan / Review drafting and aligning Do.

## Do: mapping the band reading

UX orders Past → Now → Next → further out along one time reading, with detail budgets and
signposts. How that reading meets the viewport is UI.

### Alpha column mapping (current lean)

- One column; time runs along it; past on one end, future on the other.
- Early web/mobile lean: past above, future below, open anchored on Now (scroll toward past /
  toward future). A wide client can still map the same column.
- Landscape / hierarchy pass (later): horizontal axis for scale and hierarchy (track order),
  compatible with Plan’s tracks; optional selected-goal detail beside the bands; cycle or
  critical-path emphasis. Do not invent a parallel taxonomy.

### Detail-budget scaling candidates

UX requires a budget and signposts; these are ways to spend viewport space.

- **Row shares.** Each band gets a number of rows proportional to viewport height; leftover is
  that band’s signpost.
- **Now first.** Now takes rows up to a cap that still leaves a glimpse of past and Next; the
  rest splits among other bands, thinner further from Now.
- **Thinner with distance.** Now largest; each band further from Now (either side) strictly
  smaller; viewport scales the shares together.
- **One goal, then a signpost.** Past, Next, and the first band beyond Next each show one goal
  and a signpost; Now uses what remains.

### Punt gesture

UX: move the goal further out along the time reading. UI: drag/swipe along that mapped axis, or
an explicit control when gesture is awkward (e.g. desktop).

### Presentation debt (after bare function)

- Train the opening viewport on Now (and its signpost), not on past rows.
- Visual hierarchy so bands, prominence, strain, close-out, and signposts read apart — needed
  before experiment candidates can be judged fairly; not a reason to redesign UX bands first.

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
- Do’s band column and any later hierarchy axis should stay compatible with Plan’s track order
  (same tracks, same scale reading).
- **Do calendar context (deferred).** UX wants some calendar context on Do; shape undecided
  (cue, one-track strip near Now, or otherwise). Candidates for a later iteration; do not lock
  a form into alpha before that pass ([00-modes.md](00-modes.md)).

## Out of this draft

- New wire fields, track titles, evidence/pictures, scores.
- Replacing Plan / Do / Review UX decisions already locked in the sibling specs.
