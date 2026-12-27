import { useId, useState } from "react";
import { Icon } from "../Icon.tsx";
import { useAppSelector } from "../store/hooks.ts";
import "./faultSwitcher.css";
import type { Fault } from "./faults.ts";
import type { PreviewScenarios } from "./preview.tsx";

const FAULTS: readonly { readonly fault: Fault; readonly label: string }[] = [
  { fault: "healthy", label: "Healthy" },
  { fault: "slow", label: "Slow (2.5s)" },
  { fault: "offline", label: "Offline" },
  { fault: "serverError", label: "5xx" },
  { fault: "signedOut", label: "401" },
  { fault: "rateLimited", label: "429" },
];

function faultLabel(fault: Fault): string {
  return FAULTS.find((option) => option.fault === fault)?.label ?? fault;
}

export function FaultSwitcher(props: {
  readonly scenarios: PreviewScenarios;
  readonly isInitiallyOpen: boolean;
}) {
  const { scenarios } = props;
  const [isOpen, setIsOpen] = useState(props.isInitiallyOpen);
  const [fault, setFault] = useState(scenarios.fault);
  const panelId = useId();
  /** An edit made before the first read would have nothing to conflict with. */
  const isKnown = useAppSelector((state) => state.sync.isWorkspaceKnown);

  const actions = [
    { label: "Queue sample edit", run: scenarios.queueSampleEdit },
    { label: "Rejected", run: scenarios.causeRejection },
    { label: "VersionMismatch", run: scenarios.causeConflict },
    { label: "Clear L2 & reload", run: scenarios.clearDeviceAndReload },
  ];

  return (
    <section className="wt-faults" aria-label="Preview faults">
      <button
        type="button"
        className="wt-faults-chip"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => {
          setIsOpen(!isOpen);
        }}
      >
        Simulated server · {faultLabel(fault)}
        <span className="wt-chevron" data-open={!isOpen}>
          <Icon name="chevron" sizePx={12} />
        </span>
      </button>
      <div id={panelId} className="wt-faults-panel" hidden={!isOpen}>
        <div className="wt-faults-group">
          {FAULTS.map((option) => (
            <button
              key={option.fault}
              type="button"
              aria-pressed={option.fault === fault}
              onClick={() => {
                scenarios.chooseFault(option.fault);
                setFault(option.fault);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="wt-faults-group">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              disabled={!isKnown}
              onClick={action.run}
            >
              {action.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
