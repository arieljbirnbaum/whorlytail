# 01 · UI Primitives & State Contracts

All shared primitives consume `tokens.css` and `icons.svg` / `icons.ts`.

## 1. Breakpoints & Z-Index Stack
| Token | Value | Role |
|---|---|---|
| `--wt-bp-mobile` | `< 768px` | Narrow / mobile layout (symmetric edge pull-drawers, 375px baseline) |
| `--wt-bp-tablet` | `768px – 1199px` | Compact desktop (Cycle Log collapsible, tighter Chronograph taper) |
| `--wt-bp-desktop` | `>= 1200px` | Full desktop (`1440px` baseline; docked Tray / docked Cycle Log) |
| `--wt-z-canvas` | `10` | Calendar / Chronograph `<canvas>` |
| `--wt-z-hud` | `20` | Off-screen `Now` HUD pill, floating quick-log pill |
| `--wt-z-drawer` | `30` | Mobile pull-drawers & scrim |
| `--wt-z-modal-scrim` | `40` | Modal backdrop scrim (clipped *below* top bar height) |
| `--wt-z-modal` | `50` | Unified modal dialog shell |
| `--wt-z-topbar` | `60` | Persistent global top bar (**always > modal & scrim**) |
| `--wt-z-popover` | `70` | Top-bar menus (`[mark ⌄]`, `[Plans ⌄]`), anchored `+` popovers, date/time pickers |
| `--wt-z-toast` | `80` | Bottom-left Undo / status toasts |

## 2. Global Top Bar (`height: 48px`)
- Identical control order on desktop and mobile (no separate `AB` avatar):
  - Left: the mark medallion + `[Plans ⌄]` pill trigger.
  - Center: `Calendar | Focus` segmented switcher (`Focus` carries subtle warm `--wt-spark-soft` active pill).
  - Right: conditional sync pill (such as `Offline · N queued`), then `Undo (↩)` and `Redo (↪)` icon buttons.
- **States:** `default`, `hover` (`--wt-surface-hover`), `focus-visible` (`2px solid --wt-primary` ring), `active/open` (chevron rotates `180deg`, `150ms ease-out`), `disabled` (`opacity: 0.38`, pointer-events none).
- **Mark medallion:** A raised `52px` `--wt-brand-cream` circle holding the `46px` mark, overhanging the bar's bottom edge by `8px` above unshifted track headers. An `18px` chevron pip sits on its bottom-right rim. Open, the medallion takes a `2px` `--wt-primary` ring, the pip fills with `--wt-primary`, and the menu opens `8px` below the medallion.
- **Short viewports (`max-height: 500px`):** collapses to a floating `44×26px` corner mark beside `26px` track headers, with a touch target that reaches `44px` down. The mark is a button (`aria-expanded`) that toggles the full bar and keeps its place and focus.

## 3. Unified Auto-Save Modal Shell
- Opens beneath `--wt-z-topbar`; top bar stays interactive.
- Header: clean title (no `"Edit …"` prefix) + single `×` icon close button.
- Footer (for entities): bottom-left destructive trash icon (`--wt-danger` on hover); zero `"Save"`/`"Done"` buttons; zero explainer copy.
- Keyboard: `Esc` closes modal; `Cmd/Ctrl+Z` and `Cmd/Ctrl+Shift+Z` work while open.

## 4. Guidance Cue — Pattern A (`Amber Spark Beacon`)
- Visual: `2px` `--wt-spark` ring with gentle outward pulse (`2.2s ease-in-out infinite`) anchored directly to the real persistent control.
- `prefers-reduced-motion: reduce`: animation disabled; renders a steady soft `2px` `--wt-spark` halo (`0 0 0 4px var(--wt-spark-soft)`).
- Lifecycle: strictly 1 active beacon at a time; self-extinguishes permanently on first activation of the target control.
- Pattern B (Beacon + single micro-whisper) is forbidden unless explicitly approved for a genuinely ambiguous icon-only control.

## 5. Edge Pull-Drawer Handles
- Focus and Cycle Log on mobile (`< 768px`): OS-safe thumb-zone pill tab (`min-width: 28px`, `min-height: 56px`, touch target `>= 44×44px`) inset slightly from raw screen bezel so taps and drags never trigger iOS Safari / Android Chrome edge-swipe back/forward.
- Those handles carry a rotated rounded open chevron (`>` / `<`) + optional badge (coral pip for off-screen unfinished work; entry count for Cycle Log).
- The Backlog tray toggles from one `32×58px` `--wt-primary` pull-tab welded to its left edge on every viewport, with rounded left corners and a `44px`-wide touch target.
- It carries the white nested-outliner icon above a rotated rounded open chevron that points left while closed and right while open.
