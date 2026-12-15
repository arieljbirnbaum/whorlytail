# Web client architecture (desktop locks)

Stack and composition choices for implementing Plan / Do / Review on the desktop web
client. Surface locks: [plan-do-review/modes-ui.md](plan-do-review/modes-ui.md),
[plan-do-review/plan-ui.md](plan-do-review/plan-ui.md),
[plan-do-review/do-ui.md](plan-do-review/do-ui.md),
[plan-do-review/review-ui.md](plan-do-review/review-ui.md). Visual structure (shell, Focus
chrome, empty states, palette): [web-client-visual-structure.md](web-client-visual-structure.md).
Inventory of what exists today: [web-client-inventory.md](web-client-inventory.md).

Decisions of 2026-12-13. Visual-structure amendments of 2026-12-14 are in
[web-client-visual-structure.md](web-client-visual-structure.md) (they win where noted).

## Composition: Pixi + DOM hybrid

The open-plan surface is a **hybrid**:

| Layer | Owns |
| --- | --- |
| **Pixi** | Spatial calendar ground, track wells, cycle cells, camera (pan / zoom), Backlog tray graph, schedule-drag continuum, Focus-occlude of the tray as a scene layer |
| **DOM** | Shell chrome (Focus toggle, settings), Focus band list chrome, **goal depth editor** (selection-tracking dialog — see visual structure), Review forms, account / plan list, a11y text entry |

Pixi and DOM share one intent bus and one plan model. Camera and tray live in the scene so
gesture juice (magnets, quest pulses, drag goal → cycle) stays one animation pipeline. DOM is
for typed editing and form chrome, not for faking the spatial board.

**Vue 3 Composition API** is the single app composition root (Vite/TS remains the toolchain).
**Pixi** is one leaf component: imperative scene graph inside, no deep mirroring into Vue
`ref`s. TipTap stays `@tiptap/core` on a Vue-owned host node. Seal Vue after enough dogfood
iterations; reconsider Svelte only if concrete Vue pain appears. React and Flutter stay out.

## Backlog tray: Pixi scene layer

The Backlog tray is a **Pixi layer on the same camera** as the calendar.

- Tray ↔ cell drag is one gesture pipeline.
- Focus open **hides / occludes that layer**; it does not tear down a parallel DOM world.
- Topology labels and add-goal may still use small DOM overlays when text entry needs them;
  the graph itself stays in Pixi.

**Rejected for alpha:**

- **DOM tray** as the primary graph — weaker continuum with pan/zoom and schedule-drag.
- **SVG tray synced to the Pixi camera** — only revisit if brace grammar proves painful in
  Pixi; transform lockstep is the tax.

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

The depth editor is **TipTap** via `@tiptap/core` mounted on a DOM element (Vue owns the host
node; TipTap stays vanilla `@tiptap/core` for now).

- Start **minimal** (paragraph, lists, placeholders). Grow extensions only when a lock needs
  them.
- `@tiptap/vue-3` is optional later — do not adopt it merely to “use Vue more.”

**Rejected for alpha:**

- **Lexical** — React-first; wrong grain for this host.
- **ProseMirror direct** — more ceremony than needed for a Notion-like start.
- **Full Notion clones** (BlockNote / Novel skins) — opinionated chrome and weight before the
  board works.
- **Plain textarea as the permanent editor** — fine as a temporary stub during eng, not the
  locked direction.

## Locked

- Pixi + DOM hybrid; **Vue 3 Composition API** app host; Pixi owns calendar / tray / camera
  inside one board leaf.
- Shared reactive UI model for shell / Focus / selection / Review; session stays data owner.
- Intent port at the Pixi board boundary (no host mutation of Vue-owned row DOM).
- Backlog tray in Pixi on the shared camera; Focus occludes that layer.
- Focus = scannable bands + TipTap depth **dialog** (`@tiptap/core` on a Vue-owned host).
- TipTap minimal; no Lexical / full Notion chrome for alpha.
- Visual structure (shell, empty states, palette, Review HUD): see
  [web-client-visual-structure.md](web-client-visual-structure.md).

## Provisional

- **Vue 3** sealed only after dogfood. Svelte is the fallback only if Vue shows concrete
  change-cost pain. No React / Flutter shell.

## Out of scope here

- Exact Focus toggle glyph and Finalize settle easing/audio assets (intent locked in visual
  structure; polish experiments OK).
- Full schedule-drag continuum, tension magnets, and UB quest markers.
- Outcome / remark wire + DB (Review close-out persistence).
