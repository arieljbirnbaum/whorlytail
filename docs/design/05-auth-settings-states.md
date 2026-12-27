# 05 · Auth, Settings, Offline & Destructive States Contract

**Reference mockups:** `batch1-auth-email.png`, `batch3-settings-mobile-cal-tray.png`, `batch3c-states-empty-error-delete.png`, `topbar-panda-menu.png`

## 1. Auth & Email Flows
- Light-first Peacock Teal Studio screens for Sign-in, Sign-up, Email Verification, and Password Reset.
- First-run sign-up bootstraps `My Plan` with 4 live tracks (`Year`, `Month`, `Week`, `Day`) and lands straight on Calendar with Pattern A Amber Spark Beacon on Tray `+`.

## 2. Settings Modal (via `[mark ⌄] → Settings…`)
- Opens in the unified auto-save modal shell beneath the persistent top bar; zero explainer copy.
- **Theme:** Live preview cards for **Peacock Teal** (default), **Bamboo Canopy**, and **Cobalt & Sunburst**; clicking applies immediately and pushes to global Undo.
- **Account & Calendar:** Email + verification status pill, Time zone selector (rounded open chevron), Week starts on selector (rounded open chevron), and bottom-left **Sign out**.

## 3. Offline & Sync Error States
- Non-blocking **`Offline · N queued`** pill (`surface`, `border-strong`, `ink`) in the global top bar beside `[Plans ⌄]`.
- Dismissible inline error banner with **`Retry now`** button.
- Locally modified items remain visible and tagged **`Queued locally`** in place until synced.

## 4. Two-Tier Destructive Grammar
- **Tier 1 (Single Goal or Cycle):** Instant delete with zero modal confirmation; bottom-left dark toast (`Deleted "<title>"`) with amber **`Undo`** action.
- **Tier 2 (Cascading Track or Plan):** Compact confirmation modal showing **exact blast-radius counts** (`Removes X tracks, Y cycles, and Z goals in this plan.`), `Cancel` + red `Delete plan/track` button, still undoable immediately via Undo toast after confirm.
