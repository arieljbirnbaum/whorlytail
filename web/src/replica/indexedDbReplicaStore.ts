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

const META = "meta";
const ACCOUNTS = "accounts";
const PLANS = "plans";
const OUTBOX = "outbox";
const CONFLICTS = "conflicts";
const STORES = [META, ACCOUNTS, PLANS, OUTBOX, CONFLICTS];

const BY_ACCOUNT = "byAccount";
const ACTIVE_ACCOUNT_KEY = "activeAccount";

/**
 * The database version is the number of migrations. A released migration never
 * changes; a new shape appends one that converts the rows already stored.
 */
const MIGRATIONS: readonly ((database: IDBDatabase) => void)[] = [
  (database) => {
    database.createObjectStore(META);
    database.createObjectStore(ACCOUNTS);
    database
      .createObjectStore(PLANS, { keyPath: ["account", "value.plan"] })
      .createIndex(BY_ACCOUNT, "account");
    database
      .createObjectStore(OUTBOX, { keyPath: "value.idempotencyKey" })
      .createIndex(BY_ACCOUNT, "account");
    database
      .createObjectStore(CONFLICTS, { keyPath: "value.id" })
      .createIndex(BY_ACCOUNT, "account");
  },
];

function requestResult<Result>(request: IDBRequest<Result>): Promise<Result> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB request failed"));
    };
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve();
    };
    transaction.onabort = () => {
      reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    };
  });
}

function openDatabase(name: string): Promise<IDBDatabase> {
  const request = indexedDB.open(name, MIGRATIONS.length);
  request.onupgradeneeded = (event) => {
    for (const migrate of MIGRATIONS.slice(event.oldVersion)) {
      migrate(request.result);
    }
  };
  return requestResult(request);
}

/** An unreadable row stays on the device; an unsent edit is never deleted. */
function readableRows<Row>(
  rows: readonly unknown[],
  schema: z.ZodType<{ readonly account: string; readonly value: Row }>,
): Row[] {
  return rows.flatMap((row) => {
    const parsed = schema.safeParse(row);
    if (parsed.success) {
      return [parsed.data.value];
    }
    console.error("Skipped an unreadable stored row", parsed.error);
    return [];
  });
}

function owned<Row extends z.ZodType>(value: Row) {
  return z.strictObject({ account: z.string(), value });
}

const ownedPlanSchema = owned(planRecordSchema);
const ownedEntrySchema = owned(outboxEntrySchema);
const ownedConflictSchema = owned(parkedConflictSchema);

async function readReplica(
  transaction: IDBTransaction,
  username: string,
): Promise<Replica> {
  const rowsOf = (store: string): Promise<unknown[]> =>
    requestResult(
      transaction.objectStore(store).index(BY_ACCOUNT).getAll(username),
    );
  const [account, plans, outbox, conflicts] = await Promise.all([
    requestResult<unknown>(transaction.objectStore(ACCOUNTS).get(username)),
    rowsOf(PLANS),
    rowsOf(OUTBOX),
    rowsOf(CONFLICTS),
  ]);
  const parsedAccount = accountRecordSchema.safeParse(account);
  return {
    account: parsedAccount.success ? parsedAccount.data : null,
    plans: rowsBy(readableRows(plans, ownedPlanSchema), ({ plan }) => plan),
    outbox: readableRows(outbox, ownedEntrySchema).toSorted(
      (left, right) => left.sequence - right.sequence,
    ),
    conflicts: readableRows(conflicts, ownedConflictSchema).toSorted(
      (left, right) => left.parkedAtMs - right.parkedAtMs,
    ),
  };
}

async function readActiveUsername(
  transaction: IDBTransaction,
): Promise<string | null> {
  const username = await requestResult<unknown>(
    transaction.objectStore(META).get(ACTIVE_ACCOUNT_KEY),
  );
  return typeof username === "string" ? username : null;
}

function writeChange(
  transaction: IDBTransaction,
  account: string,
  change: ReplicaChange,
): void {
  match(change)
    .with({ kind: "putAccount" }, ({ account: value }) => {
      transaction.objectStore(ACCOUNTS).put(value, value.username);
    })
    .with({ kind: "putPlan" }, ({ record: value }) => {
      transaction.objectStore(PLANS).put({ account, value });
    })
    .with({ kind: "deletePlan" }, ({ plan }) => {
      transaction.objectStore(PLANS).delete([account, plan]);
    })
    .with({ kind: "enqueue" }, ({ entry: value }) => {
      transaction.objectStore(OUTBOX).put({ account, value });
    })
    .with({ kind: "dequeue" }, ({ idempotencyKey }) => {
      transaction.objectStore(OUTBOX).delete(idempotencyKey);
    })
    .with({ kind: "park" }, ({ conflict: value }) => {
      transaction.objectStore(CONFLICTS).put({ account, value });
    })
    .with({ kind: "unpark" }, ({ id }) => {
      transaction.objectStore(CONFLICTS).delete(id);
    })
    .exhaustive();
}

export function createIndexedDbReplicaStore(name: string): ReplicaStore {
  let opening: Promise<IDBDatabase> | null = null;

  const database = (): Promise<IDBDatabase> => {
    if (opening !== null) {
      return opening;
    }
    const opened = openDatabase(name).then((connection) => {
      // Another tab is upgrading or deleting the database and waits for this.
      connection.onversionchange = () => {
        connection.close();
        opening = null;
      };
      connection.onclose = () => {
        opening = null;
      };
      return connection;
    });
    opened.catch(() => {
      opening = null;
    });
    opening = opened;
    return opened;
  };

  const inTransaction = async <Result>(
    mode: IDBTransactionMode,
    run: (transaction: IDBTransaction) => Promise<Result>,
  ): Promise<Result> => {
    const transaction = (await database()).transaction(STORES, mode);
    const done = transactionDone(transaction);
    try {
      const result = await run(transaction);
      await done;
      return result;
    } catch (error) {
      done.catch(() => undefined);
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
        const replica = await readReplica(transaction, username);
        const account =
          replica.account === null
            ? { username, timeZone, planList: null, lastSyncedAtMs: null }
            : { ...replica.account, timeZone };
        transaction.objectStore(META).put(username, ACTIVE_ACCOUNT_KEY);
        writeChange(transaction, username, { kind: "putAccount", account });
        return { ...replica, account };
      }),
    transact: (plan) =>
      inTransaction("readwrite", async (transaction) => {
        const username = await readActiveUsername(transaction);
        if (username === null) {
          return EMPTY_REPLICA;
        }
        const replica = await readReplica(transaction, username);
        const changes = plan(replica);
        for (const change of changes) {
          writeChange(transaction, username, change);
        }
        return changes.reduce(applyReplicaChange, replica);
      }),
    close: async () => {
      const connection = await opening;
      connection?.close();
      opening = null;
    },
  };
}
