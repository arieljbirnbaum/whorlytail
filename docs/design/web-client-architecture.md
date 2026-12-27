# Web client architecture (desktop locks)

Stack and composition choices for implementing Plan / Do / Review on the desktop web
client. Surface locks: [plan-do-review/modes-ui.md](plan-do-review/modes-ui.md),
[plan-do-review/plan-ui.md](plan-do-review/plan-ui.md),
[plan-do-review/do-ui.md](plan-do-review/do-ui.md),
[plan-do-review/review-ui.md](plan-do-review/review-ui.md). Visual structure (shell, Focus
chrome, empty states, palette): [web-client-visual-structure.md](web-client-visual-structure.md).
Inventory of what exists today: [web-client-inventory.md](web-client-inventory.md).

Decisions of 2026-12-25 supersede the 2026-12-13 Vue 3 + Pixi host. Visual-structure
amendments of 2026-12-14 are in
[web-client-visual-structure.md](web-client-visual-structure.md) (they win where noted).

## Composition: React + Canvas2D / DOM hybrid

The open-plan surface is a **hybrid**:

| Layer | Owns |
| --- | --- |
| **Canvas2D** | Spatial calendar ground, track surfaces, per-track tick rails and gridlines, and the viewed-time isochrone |
| **DOM / SVG** | Virtualized GPU-translated cycle cards, the `Now` polyline above them, opaque sticky track headers, Now pill, `t₀` pill and caliper jaws, shell chrome, Focus band list chrome, **goal depth editor**, Review forms, account / plan list, a11y text entry |

**React + TypeScript + Vite** is the app composition root. **Redux Toolkit** holds
normalized slices for plans, tracks, cycles, goals, schedule, and dependency edges.
Those slices hydrate from a typed `WorkspaceRepository`. The planned persistence path is
**Redux → IndexedDB → Haskell**; the first scaffold seeds the repository in memory with
wire vocabulary (`PlanListing`, `TrackRow` membership, `CycleRow`, `Goal`,
`DependencyEdge`).

Camera pan and zoom stay off Redux. A non-Redux 60fps `CameraController` owns
`(x0, t0, z_s, z_t)` and gesture state (`getSnapshot` / `subscribe` / rAF). Horizontal
position is content-space `x0`. Panning and zooming never dispatch Redux actions or
re-render React per frame.

**Vertical mapping.** Each track `i` with scale `s_i` maps time as
`y_i(t) = centerY + (z_t / s_i) * (t - t0)`, so `z_t` is pixels per cycle and is the same on
every track. Horizontal pan only translates columns: it never changes `z_t` or any track's
pixels per millisecond. A vertical drag or wheel moves `t0` at the scale under the pointer.
Gutters interpolate `1 / s` linearly between their two tracks, which keeps the pointer
mapping continuous and makes every isochrone an exact polyline: flat across each track,
straight across each gutter, and flat out to the viewport edges.

**Layers**, bottom to top: canvas, cycle cards, `Now` polyline (non-interactive, with a light
halo), sticky track headers, `t₀` pill with its caliper jaws (non-interactive), `Now` pill.

**Tick rail.** Every track reserves a rail on its left edge (44px, or 38px below a 640px
viewport) and cards start past it, so labels are never covered. Neighbors that share a scale
each keep their rail, so cards stay the same width and no track loses its axis when the
other one scrolls away. As horizontal zoom narrows the gutters, the rail widens to keep its
widest label clear of the neighbor's cards. That width is measured on the canvas, and again
whenever a font loads.

**Track headers.** A header stays at the left edge while any of its track is in view, and
slides out with the track's last 24px.

**Ticks.** Each rail is a graduated ruler. Tick times are local calendar boundaries: midnight,
ISO Monday, the 1st of the month, the 1st of the quarter, and 1 January. A track labels one
unit at a time, in three tiers:

| Tier | Marks | Drawn as |
| --- | --- | --- |
| **Major** | a labeled unit that also starts its parent | pill, heavy label, strong gridline |
| **Standard** | every other labeled unit | pill, medium label, light gridline |
| **Minor** | unlabeled sub-units | a short notch on the rail |

| Labeled unit | Standard | Major | Minor |
| --- | --- | --- | --- |
| Hours | `06:00` | `27 Dec` at midnight | hours between 6-hour labels |
| Days | `26` | `1 Jan` on the 1st | 6 hours, else 12 hours |
| Weeks | `W52` | `W01 2027` on the first ISO week | days |
| Months | `Dec` | `Jan 2027` in January | weeks, else half-months |
| Quarters | `Q4` | `Q1 2027` on Q1 | months |
| Years | `2026` | none | quarters |

A track starts from its own unit. Hours take over from days once they have room, since they
still label every midnight. Any other finer unit takes over when the view holds fewer than two
of the current one. When labels would touch, the unit coarsens, so two pills never overlap.
Minor notches need 8px between marks and disappear below that. Pills take the gutter color, so
a wide label that reaches past the rail recedes into the gutter.

**Canvas fonts.** Tick labels repaint on `document.fonts.ready` and after each tick font loads
by name. `loadingdone` alone is not enough: WebKit can leave the canvas in its fallback font
until the next pan.

**Live time and the latch.** The camera's `now` advances every second. A latch ties `t0` to
it. `nextLatch` in `camera/nowLatch.ts` is a pure reducer that owns every transition, and
`CameraController` only applies its result. React renders the jaws' state and the announcement
from latch changes, never from the paint loop.

| State | `t0` | Leaves when |
| --- | --- | --- |
| `open` | moved by pan and zoom | `Now` is activated |
| `springing` | on a critically damped spring toward `now` | it arrives, or a vertical pan |
| `latched` | equal to `now` | a vertical pan, or Escape on the `Now` pill |

- A pan counts as vertical once it has moved 6px up or down and further than it has moved
  sideways. Every 16px of sideways travel starts that count again, so slow drift in a long
  horizontal drag never adds up. Wheel and trackpad pans follow the same rule, and a 200ms pause
  starts a new one. The travel that opened the latch is then applied, so content stays under
  the finger.
- While not `open`, zoom keeps `now` on the center line and anchors horizontally at the cursor or
  the pinch midpoint. A pinch never opens the latch.
- Nothing latches by proximity. The view opens centered on `Now` with the latch open.
- Under `prefers-reduced-motion`, the camera and the jaws move at once.

**Short viewports.** At `max-height: 500px` the top bar collapses to a corner mark beside 26px
track headers, and the mark toggles the full bar. The camera's viewport takes the measured
header strip, so the center line and the `Now` limits follow the chrome in both states.

**First view.** Tracks run coarse to fine, left to right, in track order. When they do not
all fit, the view opens on the finest track at the right end, with its neighbor peeking in.

**Pinch.** Each axis scales with its finger separation. An axis holds its zoom while the
separation is under 12px and then continues from that zoom, so crossing fingers never snap it.

**Dependencies.** The idle calendar draws no dependency arcs. Edges stay in the store for
hover and selection.

Canvas2D and DOM share one plan model. DOM is for typed editing, cards, and form chrome.
The calendar ground is Canvas2D.

## Backlog tray

The Backlog tray shares the calendar camera. Tray ↔ cell drag stays one gesture pipeline.
Focus open hides / occludes that layer; it does not tear down a parallel world.
Topology labels and add-goal may still use small DOM overlays when text entry needs them.

**Rejected for alpha:**

- **DOM tray** as the only graph if it cannot stay locked to pan/zoom.
- A second independent camera for the tray.

## Focus editing: hybrid bands + depth dialog

Focus bands stay **scannable action rows** (state, markers, light chrome per
[do-ui.md](plan-do-review/do-ui.md) and [web-client-visual-structure.md](web-client-visual-structure.md)).
Deep text lives in a **selection-tracking dialog** (not a permanent third column) bound to the
selected goal. Structure CRUD (parent, deps, delete) lives on Plan’s goal modal / tray, not on
the Focus row.

- Inline on the band: act / scan affordances and in-row neighbor follow.
- Depth dialog: title/body (TipTap), goal outcome when finishing.
- Selection sync: highlighted band ↔ open dialog document (neighbor hops update the dialog).

**Rejected for alpha:**

- **Bands as the full editor** — fights detail budgets and execution scan clarity.
- **Permanent docked third column** — starves the band column; dialog keeps depth on demand
  while matching Plan’s modal CRUD pattern ([web-client-visual-structure.md](web-client-visual-structure.md)).

## Editor kit: TipTap on a DOM host

The depth editor is **TipTap** via `@tiptap/core` mounted on a DOM element (React owns the host
node; TipTap stays vanilla `@tiptap/core` for now).

- Start **minimal** (paragraph, lists, placeholders). Grow extensions only when a lock needs
  them.
- A React TipTap wrapper is optional later — do not adopt it merely to “use React more.”

**Rejected for alpha:**

- **ProseMirror direct** — more ceremony than needed for a Notion-like start.
- **Full Notion clones** (BlockNote / Novel skins) — opinionated chrome and weight before the
  board works.
- **Plain textarea as the permanent editor** — fine as a temporary stub during eng, not the
  locked direction.

## Locked

- Canvas2D + DOM hybrid; **React + TypeScript + Vite + Redux Toolkit** app host.
- Normalized RTK slices behind `WorkspaceRepository` on the path Redux → IndexedDB → Haskell.
- Non-Redux 60fps `CameraController` for pan / zoom.
- Canvas2D owns calendar ground, tick rails, and gridlines; DOM / SVG owns cards, the `Now`
  polyline, headers, the `Now` pill, and the caliper.
- `Now` latches only when activated; vertical pan opens it, horizontal pan and zoom keep it.
- Vertical zoom is independent of horizontal position.
- Shared plan model for shell / Focus / selection / Review; session stays data owner.
- Focus = scannable bands + TipTap depth **dialog** (`@tiptap/core` on a React-owned host).
- TipTap minimal; no full Notion chrome for alpha.
- Visual structure (shell, empty states, palette, Review HUD): see
  [web-client-visual-structure.md](web-client-visual-structure.md).

## Provisional

- Persist the in-memory repository through IndexedDB, then the Haskell HTTP API.
- Tray rendering may stay DOM-overlaid until schedule-drag needs a shared canvas layer.

## Out of scope here

- Exact Focus toggle glyph and Finalize settle easing/audio assets (intent locked in visual
  structure; polish experiments OK).
- Full schedule-drag continuum, tension magnets, and UB quest markers.
- Outcome / remark wire + DB (Review close-out persistence).
