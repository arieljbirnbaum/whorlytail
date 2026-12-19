import type { CacheStore } from "../persist.ts";
import type { ClientConfig, Failure, PlanSync } from "../protocol/index.ts";
import type { BacklogSync } from "../sync/backlog.ts";

export type Account = {
  readonly username: string;
  readonly timeZone: string;
};

export type SessionSink = {
  readonly changed: () => void;
  readonly notice: (text: string, tone: "error" | "info" | "clear") => void;
  readonly ended: (failure: Failure) => void;
  /** Server refused a pending backlog command — drop optimistic undo entries. */
  readonly backlogRefused: () => void;
  readonly loadFailed: () => void;
  readonly loadSucceeded: () => void;
};

export type LoadedBacklog = {
  readonly plan: string;
  backlog: BacklogSync;
  goalsEditable: boolean;
};

export type Session = {
  readonly account: Account;
  readonly cache: CacheStore;
  readonly config: ClientConfig;
  plans: PlanSync;
  loaded: LoadedBacklog | null;
  planRunning: boolean;
  backlogRunning: boolean;
  cacheOwned: boolean;
  disposed: boolean;
};
