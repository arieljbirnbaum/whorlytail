# Plan / Do / Review — UI draft (seed)

Draft only. Seeds later UI work (web and other clients). It does **not** decide abstract UX;
that lives in [plan.md](plan.md), [do.md](do.md), [review.md](review.md), and [00-modes.md](00-modes.md).
Desktop locks: [plan-ui.md](plan-ui.md), [do-ui.md](do-ui.md), [review-ui.md](review-ui.md).

Device proportions and input capabilities change how the same UX maps to a screen. Prefer
tokens in [site/tokens.css](../../../site/tokens.css); working soft-stone palette and chrome
hierarchy: [web-client-visual-structure.md](../web-client-visual-structure.md).
Notes collected 2026-12-13 from Plan / Review drafting and aligning Do.

## Do: mapping the band reading

UX orders Past → Now → Next → further out along one time reading, with detail budgets and
signposts. How that reading meets the viewport is UI.

### Alpha column mapping (desktop locked)

Desktop locks: [do-ui.md](do-ui.md) — Do panel from the right; calendar left chronometer strip;
past above / future below; UB priority over Now; explicit punt; goal outcomes + cycle remark log.

- One band column inside the Do panel; time runs along it; past above, future below; open
  anchored on Now.
- Landscape / hierarchy pass (later): horizontal axis for scale and hierarchy must rhyme with
  Plan’s tray / track order; do not invent a parallel taxonomy.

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

UX requires two abstract axes (tracks × time) and a way to reach unscheduled goals on the same
mode. **Desktop locks** (time down, per-track scale, goal tray dock/grammar/attention, nav
bindings) are in [plan-ui.md](plan-ui.md). What follows is historical seed material plus notes
still open (especially mobile).

### Axis orientation (desktop locked)

Desktop: **time down, tracks across**; past above, future below. See [plan-ui.md](plan-ui.md).
Mobile / other form factors may still try time-across later.

### Unscheduled goals (desktop locked)

Desktop: **operation tray** over the calendar (top or bottom dock, adjustable height) — not a
pool under a finite timeline. See [plan-ui.md](plan-ui.md).

### Other Plan UI seeds

- Empty tracks stay unlabelled (UX lock); the column is still a drop target for cycles.
- Per-track now marks and current-cycle intervals read stronger than past/future; tray quieter
  than scheduled occupants when not in tension — with `--wt-*` tokens, no separate Plan palette.
- Pointer vs touch hit targets and drag thresholds remain UI detail under the locked tray →
  cycle gesture.
- Sparse stub: prefer a real track × time board over “list plus calendar widget” even when few
  cycles exist.
- Do not block a usable mapping behind landscape-only chrome.

## Review: mapping the thin retro

**Desktop locks** (single-cycle star, Finished / Unfinished, Unfinished Business, free-text
outcomes, punt): [review-ui.md](review-ui.md). Older multi-track / three-bucket seeds are
superseded.

Visual seed: quieter than Do’s Now; Unfinished residue a step stronger than Finished rows.
Jump controls back to Plan for the cycle under review are chrome, not a second calendar editor.

## Mode chrome (shared)

Desktop locks: [modes-ui.md](modes-ui.md) — Focus open/closed (not a Plan/Do/Review selector);
Review per cycle; tray occluded by Focus; experiments under Settings.

- Focus toggle **shape** and **placement** remain experiments.
- Do’s band column and any later hierarchy axis should stay compatible with Plan’s track order
  (same tracks, same scale reading).
- **Do calendar context:** left chronometer strip ([do-ui.md](do-ui.md)).

## Out of this draft

- New wire fields, track titles, evidence/pictures, scores.
- Replacing Plan / Do / Review UX decisions already locked in the sibling specs.
