import type { ConflictView } from "../replica/describe.ts";

export type SyncStatus =
  | "idle"
  | "syncing"
  | "offline"
  | "error"
  | "unauthenticated"
  | "conflict";

export type SyncErrorCause = "rateLimited" | "server" | "refused" | "storage";

export type Rollback = {
  readonly id: string;
  readonly subject: string;
  readonly reason: string;
};

export type SyncState = {
  readonly status: SyncStatus;
  /** Set exactly while `status` is `error`. */
  readonly errorCause: SyncErrorCause | null;
  /** Whether a request is under way, whatever the status shows. */
  readonly isActive: boolean;
  readonly pendingCount: number;
  readonly lastSyncedAt: number | null;
  /** The wait until the next automatic retry, counted from `pausedAt`. */
  readonly retryAfterMs: number | null;
  readonly pausedAt: number | null;
  readonly lastRejection: Rollback | null;
  readonly conflicts: readonly ConflictView[];
  /** False until this device has once received the account's plans. */
  readonly isWorkspaceKnown: boolean;
};

export const INITIAL_SYNC_STATE: SyncState = {
  status: "idle",
  errorCause: null,
  isActive: false,
  pendingCount: 0,
  lastSyncedAt: null,
  retryAfterMs: null,
  pausedAt: null,
  lastRejection: null,
  conflicts: [],
  isWorkspaceKnown: false,
};
