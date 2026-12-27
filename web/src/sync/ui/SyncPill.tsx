import { useEffect, useState } from "react";
import { Icon } from "../../Icon.tsx";
import { useAppSelector } from "../../store/hooks.ts";
import type { SyncIndicator } from "./syncIndicator.ts";

const COUNTDOWN_TICK_MS = 250;

function RetryCountdown(props: { readonly retryAt: number }) {
  const { retryAt } = props;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, COUNTDOWN_TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);
  const seconds = Math.max(Math.ceil((retryAt - now) / 1_000), 0);
  return <span className="wt-sync-countdown">{seconds}s</span>;
}

export function SyncPill(props: {
  readonly indicator: SyncIndicator | null;
  readonly onRetry: () => void;
}) {
  const { indicator } = props;
  const sync = useAppSelector((state) => state.sync);
  const announcement =
    indicator === null
      ? ""
      : [indicator.label, indicator.action ?? ""].join(" ").trim();
  return (
    <>
      <span className="wt-visually-hidden" aria-live="polite">
        {announcement}
      </span>
      {indicator === null ? null : (
        <div
          className="wt-sync-pill"
          data-tone={indicator.tone}
          data-status={sync.status}
        >
          {indicator.icon === null ? null : (
            <Icon name={indicator.icon} sizePx={14} />
          )}
          {indicator.label === "" ? null : <span>{indicator.label}</span>}
          {sync.errorCause === "rateLimited" &&
          sync.pausedAt !== null &&
          sync.retryAfterMs !== null ? (
            <RetryCountdown retryAt={sync.pausedAt + sync.retryAfterMs} />
          ) : null}
          {indicator.action === null ? null : (
            <button
              type="button"
              className="wt-sync-action"
              data-tone={indicator.tone}
              aria-disabled={sync.isActive}
              onClick={props.onRetry}
            >
              {indicator.action}
            </button>
          )}
        </div>
      )}
    </>
  );
}
