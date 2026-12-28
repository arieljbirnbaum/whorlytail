import { useId, useRef, useState } from "react";
import { planAccentSolidVar } from "../domain/planAccent.ts";
import { Icon } from "../Icon.tsx";
import {
  type PlanVisibility,
  useViewPreferences,
} from "../preferences/ViewPreferences.tsx";
import { useAppSelector } from "../store/hooks.ts";
import { planAccentSelectors } from "../store/planAccentsSlice.ts";
import { planSelectors } from "../store/plansSlice.ts";
import { trackSelectors } from "../store/tracksSlice.ts";

const STATES: readonly {
  readonly value: PlanVisibility;
  readonly label: string;
}[] = [
  { value: "show", label: "Show" },
  { value: "dim", label: "Dim" },
  { value: "hide", label: "Hide" },
];

export function PlansMenu() {
  const menuId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const plans = useAppSelector((state) => planSelectors.selectAll(state.plans));
  const tracks = useAppSelector((state) =>
    trackSelectors.selectAll(state.tracks),
  );
  const accents = useAppSelector((state) => state.planAccents);
  const { visibilityOf, setVisibility, beacon, dismissBeacon } =
    useViewPreferences();

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={
          beacon === "plans" ? "wt-plans-trigger wt-beacon" : "wt-plans-trigger"
        }
        aria-expanded={isOpen}
        aria-controls={menuId}
        popoverTarget={menuId}
        onClick={() => {
          if (beacon === "plans" && !isOpen) {
            dismissBeacon("plans");
          }
        }}
      >
        Plans
        <span className="wt-chevron" data-open={isOpen}>
          <Icon name="chevron" sizePx={12} />
        </span>
      </button>
      <div
        id={menuId}
        popover="auto"
        role="dialog"
        aria-label="Plans"
        className="wt-plans-menu"
        onBeforeToggle={(event) => {
          const menu = event.currentTarget;
          const trigger = triggerRef.current;
          if (event.newState === "open" && trigger !== null) {
            const left = trigger.getBoundingClientRect().left;
            const width = Math.min(380, window.innerWidth - 16);
            menu.style.left = `${String(
              Math.max(8, Math.min(left, window.innerWidth - width - 8)),
            )}px`;
          }
        }}
        onToggle={(event) => {
          setIsOpen(event.newState === "open");
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
          }
        }}
      >
        <ul className="wt-plans-list">
          {plans.map((plan) => {
            const count = tracks.filter(
              (track) => track.plan === plan.plan,
            ).length;
            const accent =
              planAccentSelectors.selectById(accents, plan.plan)?.accent ??
              "slate";
            const visibility = visibilityOf(plan.plan);
            return (
              <li
                key={plan.plan}
                className="wt-plans-row"
                data-visibility={visibility}
              >
                <span
                  className="wt-plan-dot"
                  style={{ background: planAccentSolidVar(accent) }}
                />
                <span className="wt-plans-name">
                  <span>{plan.name}</span>
                  <span className="wt-plans-count">
                    {count} {count === 1 ? "track" : "tracks"}
                  </span>
                </span>
                <fieldset className="wt-visibility" aria-label={plan.name}>
                  {STATES.map((state) => (
                    <button
                      key={state.value}
                      type="button"
                      data-state={state.value}
                      aria-pressed={visibility === state.value}
                      onClick={() => {
                        setVisibility(plan.plan, state.value);
                      }}
                    >
                      {state.label}
                    </button>
                  ))}
                </fieldset>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
