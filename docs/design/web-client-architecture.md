# Web client architecture (desktop locks)

Stack and composition choices for implementing Plan / Do / Review on the desktop web
client. Surface locks: [plan-do-review/modes-ui.md](plan-do-review/modes-ui.md),
[plan-do-review/plan-ui.md](plan-do-review/plan-ui.md),
[plan-do-review/do-ui.md](plan-do-review/do-ui.md),
[plan-do-review/review-ui.md](plan-do-review/review-ui.md). Inventory of what exists today:
[web-client-inventory.md](web-client-inventory.md).

Decisions of 2026-12-13. Engineering against these locks is WA-18 (in progress on the
web client).

## Composition: Pixi + DOM hybrid

The open-plan surface is a **hybrid**:

| Layer | Owns |
| --- | --- |
| **Pixi** | Spatial calendar ground, track wells, cycle cells, camera (pan / zoom), Backlog tray graph, schedule-drag continuum, Focus-occlude of the tray as a scene layer |
| **DOM** | Shell chrome (Focus toggle, settings), Focus band list chrome, **docked editor**, Review forms, account / plan list, a11y text entry |

Pixi and DOM share one intent bus and one plan model. Camera and tray live in the scene so
gesture juice (magnets, quest pulses, drag goal → cycle) stays one animation pipeline. DOM is
for typed editing and form chrome, not for faking the spatial board.

The existing Vite / TypeScript / imperative-DOM client stays the host. This lock does **not**
introduce React, Vue, or Flutter for the shell.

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

## Focus editing: hybrid bands + docked editor

Focus bands stay **scannable action rows** (state, punt, requirements, light chrome per
[do-ui.md](plan-do-review/do-ui.md)). Deep text lives in a **docked, unobtrusive editor**
(side or bottom; exact placement is an experiment) bound to the selected band / goal.

- Inline on the band: act / scan affordances.
- Docked editor: title/body depth, outcomes, cycle remark log, and other Notion-like text.
- Selection sync: highlighted band ↔ editor document.

**Rejected for alpha:**

- **Bands as the full editor** — fights detail budgets and execution scan clarity.
- **Always-separate IDE-style split with no inline act** — extra step for every tap without
  a calm scan surface.

## Editor kit: TipTap on vanilla DOM

The docked editor is **TipTap** via `@tiptap/core` mounted on a DOM element. No React or Vue
binding required.

- Start **minimal** (paragraph, lists, placeholders). Grow extensions only when a lock needs
  them.
- TipTap’s React / Vue packages are optional conveniences, not a reason to adopt those
  frameworks. Vue is acceptable later only if the whole DOM shell chooses Vue for other
  reasons — not for TipTap alone.

**Rejected for alpha:**

- **Lexical** — React-first; wrong grain for this host.
- **ProseMirror direct** — more ceremony than needed for a Notion-like start.
- **Full Notion clones** (BlockNote / Novel skins) — opinionated chrome and weight before the
  board works.
- **Plain textarea as the permanent editor** — fine as a temporary stub during eng, not the
  locked direction.

## Locked

- Pixi + DOM hybrid; imperative Vite/TS host; no React/Vue/Flutter shell for this slice.
- Backlog tray in Pixi on the shared camera; Focus occludes that layer.
- Focus = scannable bands + docked TipTap editor (`@tiptap/core` on vanilla DOM).
- TipTap minimal; no Lexical / full Notion chrome for alpha.

## Out of scope here

- Exact dock placement, Focus toggle chrome shape, and visual polish (still experiments in the
  surface locks).
- Full schedule-drag continuum, tension magnets, and UB quest markers.
- Outcome / remark wire + DB (Review close-out persistence).
