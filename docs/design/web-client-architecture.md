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
| **Canvas2D** | Spatial calendar ground, track surfaces, per-track tick rails and gridlines |
| **DOM / SVG** | Virtualized GPU-translated cycle cards, the `t₀` crosshair and the `Now` polyline above them, opaque sticky track headers, Now pill, `t₀` pill and caliper jaws, shell chrome, Focus band list chrome, **goal depth editor**, Review forms, account / plan list, a11y text entry |

**React + TypeScript + Vite** is the app composition root. **Redux Toolkit** holds
normalized slices for plans, tracks, cycles, goals, schedule, and dependency edges.
Those slices hydrate from a typed `WorkspaceRepository`, on the path
**Redux → IndexedDB → Haskell** described in [Sync](#sync). There is one slice per table, and
all of them update from the same `workspace/hydrated` action, so no render sees half an update.
Separate slices keep a table's identity when only another table changed, which is what the
memoized calendar selectors compare.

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

**Layers**, bottom to top: canvas, cycle cards, `t₀` crosshair (non-interactive), `Now` polyline (non-interactive, with a light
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

## Sync

`WorkspaceRepository` is the only writer of plan data. Redux (L1) is a view of what IndexedDB
(L2) holds; the Haskell server (L3) decides.

| Layer | Holds |
| --- | --- |
| **L1 Redux** | the confirmed plans with every unsent edit applied, and the sync state |
| **L2 IndexedDB** | for one account: the last confirmed plan list and plans with their versions, the outbox, and parked conflicts |
| **L3 server** | plan versions and idempotency receipts, over `POST /query` and `POST /rpc` |

**Wire types.** `web/src/protocol/schema.generated.ts` is generated from `wire/schema/`. Every
object is closed, and a test fails when the file no longer matches the schemas.

**Account rules.** The server alone defines what a valid username, password and email address is. It
exports the rules to `wire/account-rules.json`, and `npm run protocol` generates
`web/src/session/accountRules.generated.ts` from them. The forms check against that file before they
send. Server and client both judge the samples in `wire/fixtures/account-rules.json`.

**Password strength.** The sign-up and password-reset forms load zxcvbn with its common and English
word lists on demand. After the user pauses typing, the browser also sends the first five characters
of the password's SHA-1 hash to Have I Been Pwned, with padding requested and without cookies or a
referrer, and compares the rest of the hash locally. A password found in a breach is shown as
`Exposed in a breach` at the lowest strength. The check is advisory: it does not prevent submitting
the form, and if the request fails or takes longer than five seconds, the form shows the local
estimate.

**Command rules.** An edit shows before the server answers, so `domain/applyBacklogCommand.ts`
repeats the server's rules, refusals included. Both sides run the vectors in
`wire/fixtures/backlog-commands.json`, and a test fails on the side that differs. A time zone that
the browser does not know is refused in an edit, but still shows in stored dates.

**Boot.** L1 hydrates from L2 before the first render, so a reload shows plans and unsent edits
without the server. Reconciling replaces only the rows that changed, and never moves the camera.
A device with nothing stored shows only the logo until the server says whether there is a session, then
the log-in form or skeleton tracks.

**Reads.** The client reads on boot, on `online`, on Retry, and on focus once the last sync is 15
seconds old. Each read sends the version it holds, and first confirms which account the session
belongs to. Nothing polls.

**Outbox.** An edit is stored in L2 before it is sent. Its UUID is both its row key and its
`idempotencyKey`, and stays the same on every retry, so a lost answer cannot apply an edit twice.
Edits go out in order, one at a time. A Web Lock lets one tab send at a time, and a
`BroadcastChannel` tells the other tabs when L2 changes.

**Scheduling.** `sync/scheduler.ts` is a pure step function over `loading`, `resting`, `syncing`,
`paused` and `stopped`. It alone decides when a sync starts, and `WorkspaceRepository` carries out
the step. The retry timer belongs to `paused` and ends with it. A connection lost during a sync
still counts after that sync succeeds.

**Answers.**

| Answer | Effect | Next attempt |
| --- | --- | --- |
| No answer | `offline`; edits keep queueing | backoff, `online`, or Retry |
| 401 | `unauthenticated`; L2 and the outbox stay | logging in again, or focus |
| 429 | `error` | after exactly the server's `retryAfterSeconds` |
| 503 | `error` | the longer of `retryAfterSeconds` and backoff, or Retry |
| Other 5xx | `error` | backoff, or Retry |
| `config.json` missing or unreadable | `error`, not `offline` | backoff, or Retry |
| `rejected` | that edit alone is undone, with a toast | at once, for the next edit |
| 412 | read the plan, then replay or park | at once |

A proxy's `Retry-After` header counts when the body carries no wire error, as seconds or as a date.
Backoff is 1, 2, 4, 8, 16, 32, then 60 seconds, each shortened by up to 25% at random.

**Accounts.** L2 holds one account at a time. An expired session keeps all of it, and a card over the
calendar asks for that account's password. Signing out ends the session first and then empties L1 and
L2, unsent edits included, so it asks before it drops any. It changes nothing while the server cannot be
reached, because only the server can end an `HttpOnly` cookie. An edit that arrives while it waits is
not lost: signing out stops and asks again. Logging in never replaces another account's data; that
account signs out first. L2 is also emptied when the server answers for another account. Logging in
and out take the same Web Lock as a sync, so an answer to the old session is never stored for the new
one, and the other tabs follow. An edit from a tab that still shows the previous account is dropped,
never queued for the new one.

**Starter plan.** The server starts an account without plans. After a full read finds none, the client
creates `My Plan` with a year, month, week and day track, each with its current cycle. Both commands
have fixed idempotency keys, so a second device or a repeated attempt gets the first one's answer.
An account whose starter plan is gone gets no second one.
Plan IDs are unique across the server, so they are random. A `My Plan` at version 0 has never had its
tracks, and gets them on the next sync.

**Conflicts.** After a 412, or any read that finds a newer version, each queued edit is compared
with what changed on the server. An edit collides when it writes a row that the server also
changed and would still change it. A track's position belongs to the plan's track order, which is
one row. Other edits replay silently. A colliding edit moves to `conflicts` with later edits to
the same rows, and the calendar shows the server's version meanwhile. **Keep mine** queues the
edit again under a new key. **Use server's** drops it.

**Schema versions.** The IndexedDB version is the number of migrations. A released migration
never changes; a new shape appends one. A stored plan that cannot be read is fetched again. An
unsent edit that cannot be read is kept but not sent, and the top bar counts it. A tab that still
holds an older version open makes the start fail at once and retry, rather than hang.

**Status.** The top bar shows nothing while sync is healthy. `Loading…` shows beside the skeleton
tracks, and `Syncing…` appears after 800ms. While a paused sync tries again, a disabled `Retrying…`
replaces its Retry. All three carry a spinning icon, which pulses instead under reduced motion.
The conflict pill opens and closes the conflict card, which starts open. On a short viewport the
corner mark carries the status as a dot and in its accessible name.

**Simulated server.** A pull request preview answers from an in-memory server with sample plans,
and has a switcher for each failure above. It starts signed in to a sample account and answers every
account command, and the switcher opens the links that a real server would mail. With `?api=live` it
uses the pull request's own API, on the same origin, and separate local storage. Only
`npm run build:preview` includes it. Any other build that would contain `web/src/preview/` fails. The
default build never shows sample plans.

## Backlog tray

The Backlog tray shares the calendar camera. Tray ↔ cell drag stays one gesture pipeline.
Focus open hides / occludes that layer; it does not tear down a parallel world.
Topology labels and add-goal may still use small DOM overlays when text entry needs them.

Outliner edits are built in `domain/goalOutline.ts` and sent through `WorkspaceRepository`.
`backlog/useOutlineEditor.ts` shows a new goal and any edit still being stored on top of the
Redux rows, so the next keystroke acts on the outline the user sees.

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

- Tray rendering may stay DOM-overlaid until schedule-drag needs a shared canvas layer.

## Out of scope here

- Exact Focus toggle glyph and Finalize settle easing/audio assets (intent locked in visual
  structure; polish experiments OK).
- Full schedule-drag continuum, tension magnets, and UB quest markers.
- Review close-out screens. The client stores and replays outcome and remark commands, but no
  screen writes them yet.
