import {
  type DBSchema,
  type IDBPDatabase,
  type IDBPTransaction,
  openDB,
  unwrap,
  wrap,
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

const ACCOUNT_KEY = "account";

/** Rows are read as unknown: an older or newer client may have written them. */
type Rows = { readonly key: string; readonly value: unknown };

type ReplicaSchema = DBSchema & {
  readonly account: Rows;
  readonly plans: Rows;
  readonly outbox: Rows;
  readonly conflicts: Rows;
};

type StoreName = "account" | "plans" | "outbox" | "conflicts";
type Database = IDBPDatabase<ReplicaSchema>;
type Transaction<Mode extends IDBTransactionMode> = IDBPTransaction<
  ReplicaSchema,
  StoreName[],
  Mode
>;

const STORES: StoreName[] = ["account", "plans", "outbox", "conflicts"];

/** A migration works on stores that `ReplicaSchema` no longer describes. */
type Upgrade = {
  readonly database: IDBPDatabase;
  readonly transaction: IDBPTransaction;
};

const ownedRowSchema = z.object({ account: z.string(), value: z.unknown() });

/** The first version kept each row with the username that it belonged to. */
async function keepOnlyActiveAccount({
  database,
  transaction,
}: Upgrade): Promise<void> {
  const active: unknown = await transaction
    .objectStore("meta")
    .get("activeAccount");
  const username = typeof active === "string" ? active : "";
  const account: unknown = await transaction
    .objectStore("accounts")
    .get(username);
  const rowsOf = async (store: string): Promise<readonly unknown[]> => {
    const stored: readonly unknown[] = await transaction
      .objectStore(store)
      .getAll();
    return stored.flatMap((row) => {
      const owned = ownedRowSchema.safeParse(row);
      return owned.success && owned.data.account === username
        ? [owned.data.value]
        : [];
    });
  };
  const kept = [
    { name: "plans", keyPath: "plan", rows: await rowsOf("plans") },
    {
      name: "outbox",
      keyPath: "idempotencyKey",
      rows: await rowsOf("outbox"),
    },
    { name: "conflicts", keyPath: "id", rows: await rowsOf("conflicts") },
  ];
  for (const name of [...database.objectStoreNames]) {
    database.deleteObjectStore(name);
  }
  const accountStore = database.createObjectStore("account");
  if (account !== undefined) {
    await accountStore.put(account, ACCOUNT_KEY);
  }
  for (const { name, keyPath, rows } of kept) {
    const store = database.createObjectStore(name, { keyPath });
    for (const row of rows) {
      await store.put(row);
    }
  }
}

const storedAccountSchema = z.looseObject({
  planList: z.looseObject({
    plans: z.record(z.string(), z.looseObject({})),
  }),
});

const storedPlanSchema = z.looseObject({ tables: z.looseObject({}) });

/** Plans stored before accents and track scales could be chosen have neither. */
async function addUnchosenAccentsAndScales({
  transaction,
}: Upgrade): Promise<void> {
  const accounts = await transaction.objectStore("account").openCursor();
  const account = storedAccountSchema.safeParse(accounts?.value);
  if (accounts !== null && account.success) {
    const { planList } = account.data;
    unwrap(accounts).update({
      ...account.data,
      planList: {
        ...planList,
        plans: Object.fromEntries(
          Object.entries(planList.plans).map(([plan, listing]) => [
            plan,
            { accent: null, ...listing },
          ]),
        ),
      },
    });
  }
  let cursor = await transaction.objectStore("plans").openCursor();
  while (cursor !== null) {
    const plan = storedPlanSchema.safeParse(cursor.value);
    if (plan.success) {
      unwrap(cursor).update({
        ...plan.data,
        tables: { trackScales: {}, ...plan.data.tables },
      });
    }
    cursor = await cursor.continue();
  }
}

/**
 * The database version is the number of migrations. A released migration never
 * changes; a new shape appends one that converts the rows already stored.
 */
const MIGRATIONS: readonly ((upgrade: Upgrade) => Promise<void>)[] = [
  async ({ database }) => {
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
  keepOnlyActiveAccount,
  addUnchosenAccentsAndScales,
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
      upgrade: async (database, oldVersion, _newVersion, transaction) => {
        const upgrade: Upgrade = {
          database: wrap(unwrap(database)),
          transaction: wrap(unwrap(transaction)),
        };
        for (const migrate of MIGRATIONS.slice(oldVersion)) {
          await migrate(upgrade);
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
  schema: z.ZodType<Row>,
): ReadRows<Row> {
  const rows = stored.flatMap((row) => {
    const parsed = schema.safeParse(row);
    if (parsed.success) {
      return [parsed.data];
    }
    console.error("Skipped an unreadable stored row", parsed.error);
    return [];
  });
  return { rows, unreadableCount: stored.length - rows.length };
}

async function readReplica<Mode extends IDBTransactionMode>(
  transaction: Transaction<Mode>,
): Promise<Replica> {
  const [storedAccount, storedPlans, storedOutbox, storedConflicts] =
    await Promise.all([
      transaction.objectStore("account").get(ACCOUNT_KEY),
      transaction.objectStore("plans").getAll(),
      transaction.objectStore("outbox").getAll(),
      transaction.objectStore("conflicts").getAll(),
    ]);
  const account = accountRecordSchema.safeParse(storedAccount);
  const plans = readRows(storedPlans, planRecordSchema);
  const outbox = readRows(storedOutbox, outboxEntrySchema);
  const conflicts = readRows(storedConflicts, parkedConflictSchema);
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

const ownerSchema = z.object({ username: z.string() });

/** Known even when the rest of the account's record cannot be read. */
async function readOwner(
  transaction: Transaction<"readwrite">,
): Promise<string | null> {
  const stored = await transaction.objectStore("account").get(ACCOUNT_KEY);
  const owner = ownerSchema.safeParse(stored);
  return owner.success ? owner.data.username : null;
}

function writeChange(
  transaction: Transaction<"readwrite">,
  change: ReplicaChange,
): Promise<unknown> {
  return match(change)
    .returnType<Promise<unknown>>()
    .with({ kind: "putAccount" }, ({ account }) =>
      transaction.objectStore("account").put(account, ACCOUNT_KEY),
    )
    .with({ kind: "putPlan" }, ({ record }) =>
      transaction.objectStore("plans").put(record),
    )
    .with({ kind: "deletePlan" }, ({ plan }) =>
      transaction.objectStore("plans").delete(plan),
    )
    .with({ kind: "enqueue" }, ({ entry }) =>
      transaction.objectStore("outbox").put(entry),
    )
    .with({ kind: "dequeue" }, ({ idempotencyKey }) =>
      transaction.objectStore("outbox").delete(idempotencyKey),
    )
    .with({ kind: "park" }, ({ conflict }) =>
      transaction.objectStore("conflicts").put(conflict),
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
    load: () => inTransaction("readonly", readReplica),
    activateAccount: ({ username, timeZone }) =>
      inTransaction("readwrite", async (transaction) => {
        if ((await readOwner(transaction)) !== username) {
          await clearStores(transaction);
        }
        const replica = await readReplica(transaction);
        const account =
          replica.account === null
            ? { username, timeZone, planList: null, lastSyncedAtMs: null }
            : { ...replica.account, timeZone };
        await writeChange(transaction, { kind: "putAccount", account });
        return { ...replica, account };
      }),
    clear: (isDisposable) =>
      inTransaction("readwrite", async (transaction) => {
        const replica = await readReplica(transaction);
        if (!isDisposable(replica)) {
          return replica;
        }
        await clearStores(transaction);
        return EMPTY_REPLICA;
      }),
    transact: (plan) =>
      inTransaction("readwrite", async (transaction) => {
        if ((await readOwner(transaction)) === null) {
          return EMPTY_REPLICA;
        }
        const replica = await readReplica(transaction);
        const changes = plan(replica);
        await Promise.all(
          changes.map((change) => writeChange(transaction, change)),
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
