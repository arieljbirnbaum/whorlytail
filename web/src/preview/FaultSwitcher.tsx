import { useId, useState } from "react";
import { Icon } from "../Icon.tsx";
import { useAppSelector } from "../store/hooks.ts";
import "./faultSwitcher.css";
import type { Fault } from "./faults.ts";
import type { PreviewScenarios } from "./preview.tsx";
import { SEED_INVITE, SEED_PASSWORD, SEED_USERNAME } from "./seed.ts";

const FAULTS: readonly { readonly fault: Fault; readonly label: string }[] = [
  { fault: "healthy", label: "Healthy" },
  { fault: "slow", label: "Slow (2.5s)" },
  { fault: "offline", label: "Offline" },
  { fault: "serverError", label: "5xx" },
  { fault: "rateLimited", label: "429" },
];

const SAMPLES = [
  { label: "Username", value: SEED_USERNAME },
  { label: "Password", value: SEED_PASSWORD },
  { label: "Invite", value: SEED_INVITE },
];

function faultLabel(fault: Fault): string {
  return FAULTS.find((option) => option.fault === fault)?.label ?? fault;
}

export function FaultSwitcher(props: { readonly scenarios: PreviewScenarios }) {
  const { scenarios } = props;
  const [isOpen, setIsOpen] = useState(scenarios.isPanelOpen);
  const [fault, setFault] = useState(scenarios.fault);
  const panelId = useId();
  /** The sample edits need the sample plans, read at least once. */
  const canEdit = useAppSelector(
    ({ sync }) =>
      sync.isWorkspaceKnown &&
      sync.account.kind === "present" &&
      sync.account.username === SEED_USERNAME,
  );
  const isSignedIn = useAppSelector(
    ({ sync }) =>
      sync.account.kind === "present" && sync.status !== "unauthenticated",
  );

  const actionGroups = [
    [
      {
        label: "Queue sample edit",
        run: scenarios.queueSampleEdit,
        isEnabled: canEdit,
      },
      {
        label: "Rejected",
        run: scenarios.causeRejection,
        isEnabled: canEdit,
      },
      {
        label: "VersionMismatch",
        run: scenarios.causeConflict,
        isEnabled: canEdit,
      },
      {
        label: "Empty backlog",
        run: scenarios.emptyBacklog,
        isEnabled: canEdit,
      },
      {
        label: "Clear L2 & reload",
        run: scenarios.clearDeviceAndReload,
        isEnabled: true,
      },
    ],
    [
      {
        label: "Expire session",
        run: scenarios.expireSession,
        isEnabled: isSignedIn,
      },
      {
        label: "Open verification link",
        run: () => {
          scenarios.openMailedLink("verifyEmail");
        },
        isEnabled: true,
      },
      {
        label: "Open reset link",
        run: () => {
          scenarios.openMailedLink("passwordReset");
        },
        isEnabled: true,
      },
      { label: "Start over", run: scenarios.startOver, isEnabled: true },
    ],
  ];

  return (
    <section className="wt-faults" aria-label="Preview faults">
      <button
        type="button"
        className="wt-faults-chip"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => {
          scenarios.setPanelOpen(!isOpen);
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
        {actionGroups.map((actions) => (
          <div key={actions[0]?.label} className="wt-faults-group">
            {actions.map((action) => (
              <button
                key={action.label}
                type="button"
                disabled={!action.isEnabled}
                onClick={action.run}
              >
                {action.label}
              </button>
            ))}
          </div>
        ))}
        <dl className="wt-faults-samples">
          {SAMPLES.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
