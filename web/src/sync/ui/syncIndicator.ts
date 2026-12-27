import { match } from "ts-pattern";
import type { IconName } from "../../../../design/src/icons.ts";
import type { SyncErrorCause, SyncState } from "../syncState.ts";

export type SyncIndicator = {
  readonly tone: "neutral" | "danger" | "primary" | "spark";
  readonly icon: IconName | null;
  readonly label: string;
  /** Null when only waiting helps. */
  readonly action: SyncAction | null;
};

type SyncAction = { readonly label: string; readonly icon: IconName | null };

const RETRY: SyncAction = { label: "Retry", icon: null };

/** A server that answered with a pause is not a fault to look into. */
const ERROR_ICONS: Readonly<Record<SyncErrorCause, IconName>> = {
  rateLimited: "pause",
  server: "pause",
  refused: "warning",
  misconfigured: "warning",
  storage: "warning",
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

function underWay(label: string): SyncIndicator {
  return { tone: "neutral", icon: "sync", label, action: null };
}

export function syncIndicator(
  sync: SyncState,
  isSlow: boolean,
): SyncIndicator | null {
  const queued = (label: string): string => withQueue(label, sync.pendingCount);
  return match(sync)
    .returnType<SyncIndicator | null>()
    .with({ status: "idle" }, () => unreadableEdits(sync.unreadableEditCount))
    .with({ status: "syncing" }, () => {
      if (!sync.isWorkspaceKnown) {
        return underWay("Loading…");
      }
      return isSlow
        ? underWay("Syncing…")
        : unreadableEdits(sync.unreadableEditCount);
    })
    .with({ status: "offline" }, () => ({
      tone: "neutral",
      icon: "offline",
      label: queued("Offline"),
      action: RETRY,
    }))
    .with({ status: "unauthenticated" }, () => ({
      tone: "primary",
      icon: null,
      label: sync.pendingCount === 0 ? "" : `${sync.pendingCount} queued`,
      action: { label: "Sign in to sync", icon: "lock" },
    }))
    .with({ status: "error" }, ({ cause }) => ({
      tone: "spark",
      icon: ERROR_ICONS[cause],
      label: queued(ERROR_LABELS[cause]),
      action: cause === "rateLimited" ? null : RETRY,
    }))
    .with({ status: "conflict" }, () => ({
      tone: "danger",
      icon: "conflict",
      label:
        sync.conflicts.length === 1
          ? "1 conflict"
          : `${sync.conflicts.length} conflicts`,
      action: null,
    }))
    .exhaustive();
}
