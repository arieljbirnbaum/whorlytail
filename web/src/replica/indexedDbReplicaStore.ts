import {
  type DBSchema,
  type IDBPDatabase,
  type IDBPTransaction,
  openDB,
} from "idb";
import { match } from "ts-pattern";
import { z } from "zod";
import { rowsBy } from "../domain/rows.ts";
import {
  accountRecordSchema,
  applyReplicaChange,
  EMPTY_REPLICA,
  outboxEntrySchema,
  parkedConflictSchema,
  planRecordSchema,
  type Replica,
  type ReplicaChange,
} from "./replica.ts";
import type { ReplicaStore } from "./replicaStore.ts";

const ACTIVE_ACCOUNT_KEY = "activeAccount";

/** Rows are read as unknown: an older or newer client may have written them. */
type OwnedRows<Key extends IDBValidKey> = {
  readonly key: Key;
  readonly value: unknown;
  readonly indexes: { readonly byAccount: string };
};

type ReplicaSchema = DBSchema & {
  readonly meta: { readonly key: string; readonly value: unknown };
  readonly accounts: { readonly key: string; readonly value: unknown };
  readonly plans: OwnedRows<[string, string]>;
  readonly outbox: OwnedRows<string>;
  readonly conflicts: OwnedRows<string>;
};

type StoreName = "meta" | "accounts" | "plans" | "outbox" | "conflicts";
type OwnedStoreName = "plans" | "outbox" | "conflicts";
type Database = IDBPDatabase<ReplicaSchema>;
type Transaction<Mode extends IDBTransactionMode> = IDBPTransaction<
  ReplicaSchema,
  StoreName[],
  Mode
>;

const STORES: StoreName[] = [
  "meta",
  "accounts",
  "plans",
  "outbox",
  "conflicts",
];

/**
 * The database version is the number of migrations. A released migration never
 * changes; a new shape appends one that converts the rows already stored.
 */
const MIGRATIONS: readonly ((database: Database) => void)[] = [
  (database) => {
    database.createObjectStore("meta");
    database.createObjectStore("accounts");
    database
      .createObjectStore("plans", { keyPath: ["account", "value.plan"] })
      .createIndex("byAccount", "account");
    database
      .createObjectStore("outbox", { keyPath: "value.idempotencyKey" })
      .createIndex("byAccount", "account");
    database
      .createObjectStore("conflicts", { keyPath: "value.id" })
      .createIndex("byAccount", "account");
  },
];

/**
 * Rejects instead of waiting while another tab holds an older version open, so
 * the app can start and retry. The late connection is closed once it arrives.
 */
function openDatabase(name: string, onLost: () => void): Promise<Database> {
  return new Promise((resolve, reject) => {
    let isBlocked = false;
    let connection: Database | null = null;
    openDB<ReplicaSchema>(name, MIGRATIONS.length, {
      upgrade: (database, oldVersion) => {
        for (const migrate of MIGRATIONS.slice(oldVersion)) {
          migrate(database);
        }
      },
      blocked: () => {
        isBlocked = true;
        reject(new Error("Another tab holds an older version of the storage"));
      },
      blocking: () => {
        connection?.close();
        onLost();
      },
      terminated: onLost,
    }).then((opened) => {
      if (isBlocked) {
        opened.close();
        return;
      }
      connection = opened;
      resolve(opened);
    }, reject);
  });
}

type ReadRows<Row> = {
  readonly rows: readonly Row[];
  readonly unreadableCount: number;
};

/** An unreadable row stays on the device; an unsent edit is never deleted. */
function readRows<Row>(
  stored: readonly unknown[],
  schema: z.ZodType<{ readonly account: string; readonly value: Row }>,
): ReadRows<Row> {
  const rows = stored.flatMap((row) => {
    const parsed = schema.safeParse(row);
    if (parsed.success) {
      return [parsed.data.value];
    }
    console.error("Skipped an unreadable stored row", parsed.error);
    return [];
  });
  return { rows, unreadableCount: stored.length - rows.length };
}

function owned<Row extends z.ZodType>(value: Row) {
  return z.strictObject({ account: z.string(), value });
}

const ownedPlanSchema = owned(planRecordSchema);
const ownedEntrySchema = owned(outboxEntrySchema);
const ownedConflictSchema = owned(parkedConflictSchema);

async function readReplica<Mode extends IDBTransactionMode>(
  transaction: Transaction<Mode>,
  username: string,
): Promise<Replica> {
  const rowsOf = (store: OwnedStoreName): Promise<unknown[]> =>
    transaction.objectStore(store).index("byAccount").getAll(username);
  const [storedAccount, storedPlans, storedOutbox, storedConflicts] =
    await Promise.all([
      transaction.objectStore("accounts").get(username),
      rowsOf("plans"),
      rowsOf("outbox"),
      rowsOf("conflicts"),
    ]);
  const account = accountRecordSchema.safeParse(storedAccount);
  const plans = readRows(storedPlans, ownedPlanSchema);
  const outbox = readRows(storedOutbox, ownedEntrySchema);
  const conflicts = readRows(storedConflicts, ownedConflictSchema);
  return {
    account: account.success ? account.data : null,
    plans: rowsBy(plans.rows, ({ plan }) => plan),
    outbox: outbox.rows.toSorted(
      (left, right) => left.sequence - right.sequence,
    ),
    conflicts: conflicts.rows.toSorted(
      (left, right) => left.parkedAtMs - right.parkedAtMs,
    ),
    unreadableEditCount: outbox.unreadableCount + conflicts.unreadableCount,
  };
}

async function clearStores(
  transaction: Transaction<"readwrite">,
): Promise<void> {
  await Promise.all(
    STORES.map((store) => transaction.objectStore(store).clear()),
  );
}

async function readActiveUsername<Mode extends IDBTransactionMode>(
  transaction: Transaction<Mode>,
): Promise<string | null> {
  const username = await transaction
    .objectStore("meta")
    .get(ACTIVE_ACCOUNT_KEY);
  return typeof username === "string" ? username : null;
}

function writeChange(
  transaction: Transaction<"readwrite">,
  account: string,
  change: ReplicaChange,
): Promise<unknown> {
  return match(change)
    .returnType<Promise<unknown>>()
    .with({ kind: "putAccount" }, ({ account: value }) =>
      transaction.objectStore("accounts").put(value, value.username),
    )
    .with({ kind: "putPlan" }, ({ record: value }) =>
      transaction.objectStore("plans").put({ account, value }),
    )
    .with({ kind: "deletePlan" }, ({ plan }) =>
      transaction.objectStore("plans").delete([account, plan]),
    )
    .with({ kind: "enqueue" }, ({ entry: value }) =>
      transaction.objectStore("outbox").put({ account, value }),
    )
    .with({ kind: "dequeue" }, ({ idempotencyKey }) =>
      transaction.objectStore("outbox").delete(idempotencyKey),
    )
    .with({ kind: "park" }, ({ conflict: value }) =>
      transaction.objectStore("conflicts").put({ account, value }),
    )
    .with({ kind: "unpark" }, ({ id }) =>
      transaction.objectStore("conflicts").delete(id),
    )
    .exhaustive();
}

export function createIndexedDbReplicaStore(name: string): ReplicaStore {
  let opening: Promise<Database> | null = null;

  const forget = (): void => {
    opening = null;
  };

  const database = (): Promise<Database> => {
    if (opening === null) {
      opening = openDatabase(name, forget);
      opening.catch(forget);
    }
    return opening;
  };

  const inTransaction = async <Mode extends "readonly" | "readwrite", Result>(
    mode: Mode,
    run: (transaction: Transaction<Mode>) => Promise<Result>,
  ): Promise<Result> => {
    const transaction = (await database()).transaction(STORES, mode);
    try {
      const result = await run(transaction);
      await transaction.done;
      return result;
    } catch (error) {
      transaction.done.catch(() => undefined);
      try {
        transaction.abort();
      } catch {
        // The failure already ended the transaction.
      }
      throw error;
    }
  };

  return {
    load: () =>
      inTransaction("readonly", async (transaction) => {
        const username = await readActiveUsername(transaction);
        return username === null
          ? EMPTY_REPLICA
          : readReplica(transaction, username);
      }),
    activateAccount: ({ username, timeZone }) =>
      inTransaction("readwrite", async (transaction) => {
        if ((await readActiveUsername(transaction)) !== username) {
          await clearStores(transaction);
        }
        const replica = await readReplica(transaction, username);
        const account =
          replica.account === null
            ? { username, timeZone, planList: null, lastSyncedAtMs: null }
            : { ...replica.account, timeZone };
        await Promise.all([
          transaction.objectStore("meta").put(username, ACTIVE_ACCOUNT_KEY),
          writeChange(transaction, username, { kind: "putAccount", account }),
        ]);
        return { ...replica, account };
      }),
    clear: () =>
      inTransaction("readwrite", async (transaction) => {
        await clearStores(transaction);
        return EMPTY_REPLICA;
      }),
    transact: (plan) =>
      inTransaction("readwrite", async (transaction) => {
        const username = await readActiveUsername(transaction);
        if (username === null) {
          return EMPTY_REPLICA;
        }
        const replica = await readReplica(transaction, username);
        const changes = plan(replica);
        await Promise.all(
          changes.map((change) => writeChange(transaction, username, change)),
        );
        return changes.reduce(applyReplicaChange, replica);
      }),
    close: async () => {
      const connection = await opening;
      connection?.close();
      forget();
    },
  };
}
