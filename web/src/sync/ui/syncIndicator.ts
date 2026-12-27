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
  storage: "Storage unavailable",
};

function withQueue(label: string, pendingCount: number): string {
  return pendingCount === 0 ? label : `${label} · ${pendingCount} queued`;
}

export function syncIndicator(
  sync: SyncState,
  isSlow: boolean,
): SyncIndicator | null {
  const queued = (label: string): string => withQueue(label, sync.pendingCount);
  return match(sync.status)
    .returnType<SyncIndicator | null>()
    .with("idle", () => null)
    .with("syncing", () =>
      isSlow
        ? { tone: "neutral", icon: null, label: "Syncing", action: null }
        : null,
    )
    .with("offline", () => ({
      tone: "neutral",
      icon: "offline",
      label: queued("Offline"),
      action: "Retry",
    }))
    .with("unauthenticated", () => ({
      tone: "primary",
      icon: null,
      label: sync.pendingCount === 0 ? "" : `${sync.pendingCount} queued`,
      action: "Sign in to sync",
    }))
    .with("error", () => ({
      tone: "spark",
      icon: "warning",
      label: queued(ERROR_LABELS[sync.errorCause ?? "server"]),
      action: sync.errorCause === "rateLimited" ? null : "Retry",
    }))
    .with("conflict", () => ({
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
