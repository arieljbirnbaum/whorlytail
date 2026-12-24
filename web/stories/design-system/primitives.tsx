import { useState } from "react";
import { ICON_NAMES } from "../../src/design/icons";
import {
  PLAN_ACCENTS,
  type PlanAccentId,
  THEMES,
} from "../../src/design/tokens";
import { Icon } from "../kit/icon";
import "../kit/kit.css";

const PLAN_IDS: ReadonlyArray<PlanAccentId> = [
  "teal",
  "emerald",
  "cobalt",
  "plum",
  "berry",
  "amber",
  "terracotta",
  "slate",
];

function planSolid(id: PlanAccentId): string {
  return `var(--wt-plan-${id}-solid)`;
}

function planBg(id: PlanAccentId): string {
  return `var(--wt-plan-${id}-bg)`;
}

function planFg(id: PlanAccentId): string {
  return `var(--wt-plan-${id}-fg)`;
}

export function PrimitivesCanvas() {
  const [beaconOn, setBeaconOn] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [toast, setToast] = useState("");

  return (
    <div className="wt-prim">
      <h1>Primitives & Tokens</h1>
      <p>Semantic tokens, closed SVG icons, and shared HUD primitives.</p>

      <h2>Themes</h2>
      <div className="wt-theme-grid">
        {THEMES.map((theme) => (
          <article
            key={theme.id}
            className="wt-theme-card"
            data-theme={theme.id}
          >
            <strong>{theme.label}</strong>
            <div
              className="wt-cycle"
              style={{ background: "var(--wt-primary)", minHeight: 28 }}
            />
            <span>{theme.id}</span>
          </article>
        ))}
      </div>

      <h2>Plan accents</h2>
      <div className="wt-icon-grid">
        {PLAN_IDS.map((id) => (
          <div
            key={id}
            className="wt-icon-tile"
            style={{ background: planBg(id), color: planFg(id) }}
          >
            <span
              className="wt-dot"
              style={{ background: planSolid(id), width: 16, height: 16 }}
            />
            <strong>{PLAN_ACCENTS[id].label}</strong>
          </div>
        ))}
      </div>

      <h2>Closed SVG icons</h2>
      <div className="wt-icon-grid">
        {ICON_NAMES.map((name) => (
          <div key={name} className="wt-icon-tile">
            <Icon name={name} sizePx={22} className="" />
            <span>{name}</span>
          </div>
        ))}
      </div>

      <h2>Buttons</h2>
      <div className="wt-topbar-left">
        <button type="button" className="wt-primary">
          Continue
        </button>
        <button type="button" className="wt-ghost">
          Cancel
        </button>
        <button type="button" className="wt-danger-btn">
          Delete plan
        </button>
        <button type="button" className="wt-pill">
          Plans
          <Icon name="chevron" sizePx={12} className="wt-chevron" />
        </button>
      </div>

      <h2>Pattern A Beacon</h2>
      <button
        type="button"
        className={beaconOn ? "wt-plus wt-beacon" : "wt-plus"}
        onClick={() => setBeaconOn(false)}
      >
        <Icon name="plus" sizePx={16} className="" />
      </button>

      <h2>Modal</h2>
      <button
        type="button"
        className="wt-ghost"
        onClick={() => setModalOpen(true)}
      >
        Open goal
      </button>
      {modalOpen ? (
        <div className="wt-modal" role="dialog" aria-label="Ship Alpha 1 RC">
          <header>
            <strong>Ship Alpha 1 RC</strong>
            <button
              type="button"
              className="wt-icon-btn"
              onClick={() => setModalOpen(false)}
            >
              <Icon name="close" sizePx={16} className="" />
            </button>
          </header>
          <div className="wt-modal-body">
            <label className="wt-field-wrap">
              Description
              <textarea
                className="wt-area"
                defaultValue="Lock the design language."
              />
            </label>
          </div>
          <footer>
            <button
              type="button"
              className="wt-icon-btn"
              onClick={() => {
                setModalOpen(false);
                setToast('Deleted "Ship Alpha 1 RC"');
              }}
            >
              <Icon name="trash" sizePx={16} className="" />
            </button>
          </footer>
        </div>
      ) : null}

      <h2>Toasts</h2>
      <button
        type="button"
        className="wt-ghost"
        onClick={() => setToast('Deleted "Fix email link"')}
      >
        Show undo toast
      </button>
      {toast.length > 0 ? (
        <div className="wt-toast">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast("")}>
            Undo
          </button>
        </div>
      ) : null}
    </div>
  );
}
