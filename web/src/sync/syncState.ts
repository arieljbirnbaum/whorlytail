import type { ConflictView } from "../replica/describe.ts";

export type SyncErrorCause =
  | "rateLimited"
  | "server"
  | "refused"
  | "misconfigured"
  | "storage";

export type Rollback = {
  readonly id: string;
  readonly subject: string;
  readonly reason: string;
};

/** `retryAfterMs` is the wait until the next automatic retry, from `pausedAt`. */
export type SyncCondition =
  | { readonly status: "idle" }
  | { readonly status: "syncing" }
  | { readonly status: "conflict" }
  | { readonly status: "unauthenticated" }
  | {
      readonly status: "offline";
      readonly pausedAt: number;
      readonly retryAfterMs: number | null;
    }
  | {
      readonly status: "error";
      readonly cause: SyncErrorCause;
      readonly pausedAt: number;
      readonly retryAfterMs: number;
    };

/** Whose data this device holds. An expired session leaves it `present`. */
export type AccountPresence =
  /** Nothing is stored, and the server has not said yet whether a session exists. */
  | { readonly kind: "unknown" }
  | { readonly kind: "absent" }
  | { readonly kind: "present"; readonly username: string };

export type SyncState = SyncCondition & {
  readonly account: AccountPresence;
  /** Whether a request is under way, whatever the status shows. */
  readonly isActive: boolean;
  readonly pendingCount: number;
  /** Stored edits that this version of the client cannot read or send. */
  readonly unreadableEditCount: number;
  readonly lastSyncedAt: number | null;
  readonly lastRejection: Rollback | null;
  readonly conflicts: readonly ConflictView[];
  /** False until this device has once received the account's plans. */
  readonly isWorkspaceKnown: boolean;
};

export const INITIAL_SYNC_STATE: SyncState = {
  status: "idle",
  account: { kind: "unknown" },
  isActive: false,
  pendingCount: 0,
  unreadableEditCount: 0,
  lastSyncedAt: null,
  lastRejection: null,
  conflicts: [],
  isWorkspaceKnown: false,
};
