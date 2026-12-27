import type { Profile } from "../protocol/schema.generated.ts";
import type { Replica, ReplicaChange } from "./replica.ts";

/**
 * Durable storage for the replica. Each call is one transaction, so several
 * tabs can share the storage, and each returns the replica it leaves behind.
 */
export type ReplicaStore = {
  readonly load: () => Promise<Replica>;
  /** Other accounts keep their data and their unsent edits. */
  readonly activateAccount: (profile: Profile) => Promise<Replica>;
  readonly transact: (
    plan: (replica: Replica) => readonly ReplicaChange[],
  ) => Promise<Replica>;
  readonly close: () => Promise<void>;
};
