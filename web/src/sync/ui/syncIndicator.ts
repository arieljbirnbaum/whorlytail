import { match } from "ts-pattern";
import type { IconName } from "../../../../design/src/icons.ts";
import type { SyncErrorCause, SyncState } from "../syncState.ts";

export type SyncIndicator = {
  readonly tone: "neutral" | "danger" | "primary" | "spark";
  readonly icon: IconName | null;
  readonly label: string;
  /** Null when only waiting helps. */
  readonly action: string | null;
};

const ERROR_LABELS: Readonly<Record<SyncErrorCause, string>> = {
  rateLimited: "Too many requests",
  server: "Server error",
  refused: "Sync failed",
  misconfigured: "Server settings missing",
  storage: "Storage unavailable",
};

function withQueue(label: string, pendingCount: number): string {
  return pendingCount === 0 ? label : `${label} · ${pendingCount} queued`;
}

/** Shown when nothing else is wrong, because those edits stay unsent. */
function unreadableEdits(count: number): SyncIndicator | null {
  return count === 0
    ? null
    : {
        tone: "spark",
        icon: "warning",
        label:
          count === 1 ? "1 edit can't be read" : `${count} edits can't be read`,
        action: null,
      };
}

export function syncIndicator(
  sync: SyncState,
  isSlow: boolean,
): SyncIndicator | null {
  const queued = (label: string): string => withQueue(label, sync.pendingCount);
  return match(sync)
    .returnType<SyncIndicator | null>()
    .with({ status: "idle" }, () => unreadableEdits(sync.unreadableEditCount))
    .with({ status: "syncing" }, () =>
      isSlow
        ? { tone: "neutral", icon: null, label: "Syncing", action: null }
        : unreadableEdits(sync.unreadableEditCount),
    )
    .with({ status: "offline" }, () => ({
      tone: "neutral",
      icon: "offline",
      label: queued("Offline"),
      action: "Retry",
    }))
    .with({ status: "unauthenticated" }, () => ({
      tone: "primary",
      icon: null,
      label: sync.pendingCount === 0 ? "" : `${sync.pendingCount} queued`,
      action: "Sign in to sync",
    }))
    .with({ status: "error" }, ({ cause }) => ({
      tone: "spark",
      icon: "warning",
      label: queued(ERROR_LABELS[cause]),
      action: cause === "rateLimited" ? null : "Retry",
    }))
    .with({ status: "conflict" }, () => ({
      tone: "danger",
      icon: "warning",
      label:
        sync.conflicts.length === 1
          ? "1 conflict"
          : `${sync.conflicts.length} conflicts`,
      action: null,
    }))
    .exhaustive();
}
