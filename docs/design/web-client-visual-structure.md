# Web client visual structure (desktop)

Working lock for **layout, chrome, and visual hierarchy** of the desktop web client before
implementation slicing. Abstract UX and mode meaning stay in [plan-do-review/](plan-do-review/);
composition stack in [web-client-architecture.md](web-client-architecture.md).

Decisions of **2026-12-14** (WA-28 walkthrough with Ariel). Where this document **amends** an
older surface or architecture lock, this file wins for visual structure until those docs are
reconciled.

**Scene vs HUD:** the spatial calendar is the game **scene** (Pixi leaf). Shell, Focus bands,
dialogs, tray chrome, and Review are **HUD** over that scene.

---

## Cross-cutting

### Guide to the normal path

Prefer routing the player to the **rightful surface** over an exceptional shortcut that appears
only when something is empty and then disappears. Shortcuts may exist, but not *only* in empty
states — otherwise the exception is learned instead of the habit.

Example: Focus with no current/future cycle → guide toward the **calendar** to add a cycle;
do not put an empty-band-only “Add cycle…” that vanishes after success.

### Undo / redo

- One **app-wide** stack for the open workspace (all visible plans).
- Covers structure, schedule, Focus acts, and Review mutations.
- Does **not** cover pan/zoom or Focus open/close (navigation).
- Quiet Undo/Redo in the shell (shortcuts-only OK when narrow); Ctrl/Cmd+Z,
  Shift+Ctrl/Cmd+Z.
- Optional short toast after spatial/destructive acts (“Scheduled · Undo”).
- TipTap/title: coalesce keystrokes into steps; redo cleared on new edit.
- Memory-only in alpha; refused server commands do not push fake entries.

---

## Plan — calendar + tray

### Calendar ground

- Time down, tracks across; label rhythm from each track’s **scale**.
- Per-track Δt→px; shared Δt scroll; viewed instant as the cross-track align moment.
- Viewport may show a subset of tracks (more off-screen when zoomed in).
- **Multi-plan:** several plans on **one** scene (e.g. cross-plan conflicts). Look:
  **context-tinted interleaved tracks** (not stacked separate calendars).
- Containment diagonals: quiet cycle-containment cue; not a gesture target; **omit by
  default** when multiple plans are visible.
- Zoom/drill targets a **cycle** (or a place a cycle could land), not the diagonals.

### Backlog tray

- Over the ground when Focus is closed; occluded when Focus is open.
- Dock top or bottom; goals hug the calendar-facing rim (top-aligned if bottom-docked,
  bottom-aligned if top-docked).
- Expanded tray = backlog editor / goal-graph home.
- Chrome: floating **add-goal** control + optional floating **search** (enough).
- Search: highlight in place + prev/next (no jump-away filter view).
- Graph: connected components stacked (continuous vertical scroll); per component,
  comprises ancestry levels horizontal (horizontal scroll per component).
- Schedule: tray → cycle cell is primary; pickers are fallback.

### Goal CRUD

- Structure CRUD lives on Plan (expanded tray / modal), not on Focus rows.
- Alpha: floating add + **goal edit modal** (title, TipTap description, plan when
  multi-plan, parent, blocked-by / blocks, due + schedule note, quiet status, delete).
- Footer: **Close** only — no “Done” (confused with goal state `completed`). Persist on
  blur/autosave; Close dismisses.

---

## Focus (Do)

| Part | Delivers |
| --- | --- |
| Chronometer | Time left in each track’s **current** cycle; tinted wells; omit/empty if none |
| Band column | Act timeline; open on Now or UB; detail thins with distance |
| UB band | **Overdue goal rows** + **Reviewable cycle entries**; priority over Now |
| Goal row | Scan/act: state, title as label, markers, `⋯` |
| Neighbor strip | Navigate graph edges (not edit) |
| Depth | Title / TipTap / outcome in a **selection-tracking dialog** |
| Continuum | Same Pixi leaf board ↔ strip; tray occluded; selection memory |

**Amend:** Focus depth is a **dialog**, not a permanent docked third column
([web-client-architecture.md](web-client-architecture.md) “docked editor” reading). TipTap
remains the editor kit on a DOM host inside that dialog.

**Amend:** Unfinished Business on Focus includes **overdue goals** as well as cycles due for
Review ([do-ui.md](plan-do-review/do-ui.md) previously named cycles only).

### Rows

- Ordinary bands: **Punt** inside `⋯` (not a hero action).
- **UB overdue goal rows** and **Review Unfinished:** **Punt is prominent**.
- No description / parent / dependency admin / delete on the default row.
- Alpha markers: current-cycle prominence vs quiet out-of-cycle; overdue strain; blocked ≠
  punted; punted; UB cycle entries are a different row species.
- Neighbor-follow: chips when selected; hop + back-stack; overflow `+N`; structure edits stay
  on the Plan modal.

### Chronometer and continuum

- Pixi collapsed wells in track order; fill = elapsed in current cycle; now mark; context tint;
  narrow → sparklines. UB does not hijack the strip.
- Board morphs to strip; tray returns with Focus-close; bands from the right on open.
- Jump to now trains the **band** viewport (and strip clocks), not Pixi camera only.

### Focus toggle

- The Plan ↔ Do control in the bar (no three-way mode tab).
- Alpha default: one labeled bar toggle; exact glyph/animation may stay an experiment.

---

## Review

- One cycle; HUD slide-over/dialog over the scene; entry from Plan or Focus UB cycle entry.
- Unfinished (stronger; prominent Punt; catch-up state / goal outcome / notes) + Finished
  (quieter).
- Cycle remarks appendable on Review; distinct from cycle outcome.
- Explicit **Finish cycle** when finish conditions are met — not silent auto-complete when
  fields happen to be full.
- Finalize feedback: **physical settle** (panel seats, UB marker resolves, optional quiet
  clack). Not spectacle (flash, confetti).

---

## Empty / first-run

| Situation | Guide to |
| --- | --- |
| No tracks | Calendar → add track |
| No current/future cycle | Calendar → add cycle |
| No goals | Tray + always-on add control |
| Nothing to act on (structure exists) | Honest empty + route to Plan/tray if that is the gap |
| New **empty** plan | **Focus closed** first so calendar setup is the ground |

**Amend:** first open of an *empty* plan is Focus **closed**. Once there is structure,
last-used Focus per plan still applies ([modes-ui.md](plan-do-review/modes-ui.md) “first open
→ Focus open” for empty plans).

---

## Shell

- Full-bleed scene; thin bar HUD — not a permanent plans + detail form layout.
- Focus toggle primary; Jump secondary; Undo/Redo quiet; Settings holds experiments.
- Plan presence: **bar-first** compact control (name/tint → menu). Optional small floating HUD
  for multi-plan show/dim/hide. **No permanent plan rail.**
- Account/brand chrome stays demoted.

---

## Type, hierarchy, and palette

Hierarchy: scene → act (Focus/Review rows, Finalize) → depth (dialogs) → chrome (bar/FAB/`⋯`)
→ signal (urgency). Nunito is fine for alpha.

Subtle organic glow or soft purple is allowed when it feels inherent; add-on spectacle is not.

### Working palette — warm linen + marigold

Form follows function: **red family = urgency and tension only** (conflicts, strain, alerts).
Do not use rust/red as routine chrome or large fills (today’s rust-heavy chrome is rejected as
tiresome). Surfaces are warm linen and cream, not cool stone grey. Primary actions are marigold;
secondary and ghost controls stay quiet.

| Role | Hex | Notes |
| --- | --- | --- |
| Ground | `#F4EFE6` | Warm linen scene field |
| Surface | `#FFFDF8` | Warm cream HUD / dialogs |
| Quiet chrome | `#6B5344` | Warm secondary labels, bar chrome |
| Ink | `#2A1B19` | Warm body ink |
| Line | `#E4D3BC` | Warm borders |
| Marigold | `#F2A93B` | Primary actions, FAB, now accent |
| Urgency | `#E8232A` | Strain, conflict, alerts only |
| Plan tints | slate-blue / leaf / plum / sand (examples) | Not rust |

**Brand / tokens:** amend `site/tokens.css` / `web` `--wt-*` so rust is not secondary chrome;
map the roles above when a styling or brand slice lands. If brand tokens cannot support
calm/playful rest states, revise the brand palette rather than force rust into every surface.

---

## Locked

- Scene = calendar; HUD = shell / Focus / dialogs / tray chrome / Review.
- Guide-to-normal-path for empty states; multi-plan interleaved tinted tracks; tray graph +
  FAB/search; goal CRUD modal with Close only.
- Focus = chronometer + bands + neighbor-follow + depth **dialog**; UB = overdue goals +
  Review cycles; continuum morph; empty plan opens Focus closed.
- Review = one-cycle HUD; catch-up edits; prominent Unfinished punt; explicit Finish cycle with
  settle feedback.
- Undo/redo app-wide; warm linen + marigold working palette; red = urgency only.

## Out of this lock set

- Implementation slicing / PR sequencing.
- Exact Focus toggle glyph experiments; Finalize easing curves / audio assets.
- Full brand-guidelines rewrite beyond the token remap above.
- Close-out-parent and other Do experiments still under Settings.
