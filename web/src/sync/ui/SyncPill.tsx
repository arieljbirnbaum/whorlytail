import type { IconName } from "../../../../design/src/icons.ts";
import { Icon } from "../../Icon.tsx";
import { useAppSelector } from "../../store/hooks.ts";
import { useSecondsUntil, waitLabel } from "../../useSecondsUntil.ts";
import type { SyncIndicator } from "./syncIndicator.ts";

function RetryCountdown(props: { readonly retryAt: number }) {
  const seconds = useSecondsUntil(props.retryAt);
  return <span className="wt-sync-countdown">{waitLabel(seconds)}</span>;
}

function PillIcon(props: { readonly name: IconName }) {
  return (
    <span className="wt-sync-icon" data-spinning={props.name === "sync"}>
      <Icon name={props.name} sizePx={14} />
    </span>
  );
}

function PillSummary(props: { readonly indicator: SyncIndicator }) {
  const { icon, label } = props.indicator;
  return (
    <>
      {icon === null ? null : <PillIcon name={icon} />}
      {label === "" ? null : <span>{label}</span>}
    </>
  );
}

function PillAction(props: {
  readonly indicator: SyncIndicator;
  readonly onAction: () => void;
}) {
  const { action, tone } = props.indicator;
  const sync = useAppSelector((state) => state.sync);
  const isPaused = sync.status === "offline" || sync.status === "error";
  if (isPaused && sync.isActive) {
    return (
      <button type="button" className="wt-sync-action" disabled aria-busy>
        <PillIcon name="sync" />
        Retrying…
      </button>
    );
  }
  if (sync.status === "error" && sync.cause === "rateLimited") {
    return <RetryCountdown retryAt={sync.pausedAt + sync.retryAfterMs} />;
  }
  return action === null ? null : (
    <button
      type="button"
      className="wt-sync-action"
      data-tone={tone}
      aria-disabled={sync.isActive}
      onClick={props.onAction}
    >
      {action.icon === null ? null : <PillIcon name={action.icon} />}
      {action.label}
    </button>
  );
}

export function StatusPill(props: {
  readonly indicator: SyncIndicator;
  readonly onAction: () => void;
}) {
  const { indicator } = props;
  const status = useAppSelector((state) => state.sync.status);
  return (
    <div
      className="wt-sync-pill"
      data-tone={indicator.tone}
      data-status={status}
    >
      <PillSummary indicator={indicator} />
      <PillAction indicator={indicator} onAction={props.onAction} />
    </div>
  );
}

export function SyncPill(props: {
  readonly indicator: SyncIndicator | null;
  readonly conflictCardId: string;
  readonly isConflictCardOpen: boolean;
  readonly onToggleConflictCard: () => void;
  readonly onAction: () => void;
}) {
  const { indicator } = props;
  const status = useAppSelector((state) => state.sync.status);
  const announcement =
    indicator === null
      ? ""
      : [indicator.label, indicator.action?.label ?? ""].join(" ").trim();
  return (
    <>
      <span className="wt-visually-hidden" aria-live="polite">
        {announcement}
      </span>
      {indicator === null ? null : status === "conflict" ? (
        <button
          type="button"
          className="wt-sync-pill"
          data-tone={indicator.tone}
          data-status={status}
          aria-expanded={props.isConflictCardOpen}
          aria-controls={props.conflictCardId}
          onClick={props.onToggleConflictCard}
        >
          <PillSummary indicator={indicator} />
          <span className="wt-chevron" data-open={props.isConflictCardOpen}>
            <Icon name="chevron" sizePx={12} />
          </span>
        </button>
      ) : (
        <StatusPill indicator={indicator} onAction={props.onAction} />
      )}
    </>
  );
}
