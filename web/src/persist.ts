import { isGoalState, type GoalRecord, type GoalState } from "./goals.ts";
import { exactKeys, isRecord, readString, readVersion } from "./json.ts";
import type { PlanRecord } from "./plans.ts";
import { parsePlanList } from "./protocol.ts";

const databaseName = "whorlytail";
const openDatabases = new Set<IDBDatabase>();

export interface StoredAccount {
  readonly username: string;
  readonly timeZone: string;
  readonly openPlan: string | null;
  readonly serverName: string;
}

export interface StoredPlans {
  readonly version: number;
  readonly plans: readonly PlanRecord[];
}

export interface StoredBacklog {
  readonly version: number;
  readonly goals: readonly GoalRecord[];
}

export interface CacheSnapshot {
  readonly account: StoredAccount;
  readonly plans: StoredPlans;
  readonly backlog: StoredBacklog | null;
}

export class CacheStore {
  private tail: Promise<void> = Promise.resolve();
  private closed = false;

  load(serverName: string): Promise<CacheSnapshot | null> {
    return this.enqueue(() => this.read(serverName));
  }

  loadBacklog(plan: string): Promise<StoredBacklog | null> {
    return this.enqueue(() =>
      this.transact("readonly", async (stores) => parseStoredBacklog(await requestResult(stores.backlogs.get(plan)))),
    );
  }

  saveAccount(account: StoredAccount): Promise<void> {
    return this.enqueue(async () => {
      await this.transact("readwrite", async (stores) => {
        stores.meta.put(account, "account");
      });
    });
  }

  savePlans(plans: StoredPlans): Promise<void> {
    return this.enqueue(async () => {
      await this.transact("readwrite", async (stores) => {
        stores.plans.put(plans, "list");
      });
    });
  }

  saveBacklog(plan: string, backlog: StoredBacklog): Promise<void> {
    return this.enqueue(async () => {
      await this.transact("readwrite", async (stores) => {
        stores.backlogs.put(backlog, plan);
      });
    });
  }

  async clear(): Promise<void> {
    this.closed = true;
    await this.barrier();
    await waitForTurn();
    await emptyStores();
    await deleteDatabase();
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error("cache is closed"));
    const run = this.tail.then(work, work);
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private barrier(): Promise<void> {
    return this.tail;
  }

  private async read(serverName: string): Promise<CacheSnapshot | null> {
    return this.transact("readonly", async (stores) => {
      const accountValue = await requestResult(stores.meta.get("account"));
      if (accountValue === undefined) return null;
      const account = parseStoredAccount(accountValue, serverName);
      if (account === null) return null;
      const plansValue = await requestResult(stores.plans.get("list"));
      let plans: StoredPlans;
      if (plansValue === undefined) plans = { version: 0, plans: [] };
      else {
        const parsed = parseStoredPlans(plansValue);
        if (parsed === null) return null;
        plans = parsed;
      }
      let backlog: StoredBacklog | null = null;
      if (account.openPlan !== null) {
        const backlogValue = await requestResult(stores.backlogs.get(account.openPlan));
        if (backlogValue !== undefined) {
          backlog = parseStoredBacklog(backlogValue);
          if (backlog === null) return null;
        }
      }
      return { account, plans, backlog };
    });
  }

  private async transact<T>(
    mode: IDBTransactionMode,
    work: (stores: { meta: IDBObjectStore; plans: IDBObjectStore; backlogs: IDBObjectStore }) => Promise<T>,
  ): Promise<T> {
    const db = await openDatabase();
    try {
      const transaction = db.transaction(["meta", "plans", "backlogs"], mode);
      const stores = {
        meta: transaction.objectStore("meta"),
        plans: transaction.objectStore("plans"),
        backlogs: transaction.objectStore("backlogs"),
      };
      const result = await work(stores);
      await transactionDone(transaction);
      return result;
    } finally {
      openDatabases.delete(db);
      db.close();
    }
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
      if (!db.objectStoreNames.contains("plans")) db.createObjectStore("plans");
      if (!db.objectStoreNames.contains("backlogs")) db.createObjectStore("backlogs");
    };
    request.onsuccess = () => {
      const db = request.result;
      openDatabases.add(db);
      db.onversionchange = () => {
        openDatabases.delete(db);
        db.close();
      };
      resolve(db);
    };
    request.onerror = () => reject(errorOf(request.error, "indexedDB open failed"));
  });
}

async function emptyStores(): Promise<void> {
  const db = await openDatabase();
  try {
    if (!db.objectStoreNames.contains("meta")) return;
    const transaction = db.transaction(["meta", "plans", "backlogs"], "readwrite");
    transaction.objectStore("meta").clear();
    transaction.objectStore("plans").clear();
    transaction.objectStore("backlogs").clear();
    await transactionDone(transaction);
  } finally {
    openDatabases.delete(db);
    db.close();
  }
}

function deleteDatabase(): Promise<void> {
  for (const db of openDatabases) db.close();
  openDatabases.clear();
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName);
    const timer = setTimeout(() => reject(new Error("indexedDB delete blocked")), 2000);
    request.onsuccess = () => {
      clearTimeout(timer);
      resolve();
    };
    request.onerror = () => {
      clearTimeout(timer);
      reject(errorOf(request.error, "indexedDB delete failed"));
    };
  });
}

function waitForTurn(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function requestResult(request: IDBRequest): Promise<unknown> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const value: unknown = request.result;
      resolve(value);
    };
    request.onerror = () => reject(errorOf(request.error, "indexedDB request failed"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(errorOf(transaction.error, "indexedDB transaction failed"));
    transaction.onabort = () => reject(errorOf(transaction.error, "indexedDB transaction aborted"));
  });
}

function errorOf(error: DOMException | null, fallback: string): Error {
  if (error === null) return new Error(fallback);
  return error;
}

export function parseStoredAccount(value: unknown, serverName: string): StoredAccount | null {
  if (!isRecord(value) || !exactKeys(value, ["username", "timeZone", "openPlan", "serverName"])) return null;
  const username = readString(value, "username");
  const timeZone = readString(value, "timeZone");
  const storedServer = readString(value, "serverName");
  if (username === null || timeZone === null || storedServer !== serverName) return null;
  if (value.openPlan !== null && typeof value.openPlan !== "string") return null;
  return { username, timeZone, openPlan: value.openPlan, serverName };
}

export function parseStoredPlans(value: unknown): StoredPlans | null {
  if (!isRecord(value) || !exactKeys(value, ["version", "plans"])) return null;
  const version = readVersion(value.version);
  const plans = parsePlanList(value.plans);
  if (version === null || plans === null) return null;
  return { version, plans };
}

export function parseStoredBacklog(value: unknown): StoredBacklog | null {
  if (!isRecord(value) || !exactKeys(value, ["version", "goals"])) return null;
  const version = readVersion(value.version);
  if (version === null || !Array.isArray(value.goals)) return null;
  const goals: GoalRecord[] = [];
  const seen = new Set<string>();
  for (const entry of value.goals) {
    const goal = parseStoredGoal(entry);
    if (goal === null || seen.has(goal.id)) return null;
    seen.add(goal.id);
    goals.push(goal);
  }
  return { version, goals };
}

function parseStoredGoal(value: unknown): GoalRecord | null {
  if (!isRecord(value) || !exactKeys(value, ["id", "state", "title", "description"])) return null;
  const id = readString(value, "id");
  const title = readString(value, "title");
  const description = readString(value, "description");
  if (id === null || title === null || description === null) return null;
  if (!isGoalState(value.state)) return null;
  const state: GoalState = value.state;
  return { id, state, title, description };
}
