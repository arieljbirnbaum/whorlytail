import type { Profile } from "../protocol/schema.generated.ts";
import type { Replica, ReplicaChange } from "./replica.ts";

/**
 * Durable storage for the replica of one account at a time. Each call is one transaction, so several
 * tabs can share the storage, and each returns the replica it leaves behind.
 */
export type ReplicaStore = {
  readonly load: () => Promise<Replica>;
  /** Deletes everything first when it holds another account. */
  readonly activateAccount: (profile: Profile) => Promise<Replica>;
  /** Deletes every row, unless `isDisposable` refuses the replica it finds. */
  readonly clear: (
    isDisposable: (replica: Replica) => boolean,
  ) => Promise<Replica>;
  readonly transact: (
    plan: (replica: Replica) => readonly ReplicaChange[],
  ) => Promise<Replica>;
  readonly close: () => Promise<void>;
};
