import { z } from "zod";
import {
  type DependencyEdge,
  dependencyEdgeListSchema,
} from "./domain/dependencies.ts";
import { type GoalRecord, goalRecordSchema } from "./domain/goals.ts";
import { type ParentLink, parentLinkListSchema } from "./domain/parents.ts";
import { planListSchema } from "./domain/plans.ts";
import {
  cycleReviewRows,
  goalOutcomeRows,
  reviewNotesFromRows,
} from "./domain/review.ts";
import {
  type DueRow,
  dueRowListSchema,
  type SchedulePlacement,
  schedulePlacementListSchema,
} from "./domain/schedule.ts";
import { type WireTrackRow, wireTrackListSchema } from "./domain/tracks.ts";
import { uniqueOn, versionSchema } from "./json.ts";
import type { Backlog } from "./model/backlog.ts";
import type { Plans } from "./model/plans.ts";

export function cacheDatabaseName(
  serverName: string,
  username: string,
  incarnationId: string,
): string {
  return `whorlytail:${serverName}:${username}:${incarnationId}`;
}

export function cacheDatabasePrefix(serverName: string): string {
  return `whorlytail:${serverName}:`;
}

export function cacheUserPrefix(serverName: string, username: string): string {
  return `whorlytail:${serverName}:${username}:`;
}

export async function listCacheDatabaseNames(
  serverName: string,
  username: string,
): Promise<readonly string[]> {
  const prefix = cacheUserPrefix(serverName, username);
  const databases = await indexedDB.databases();
  const names: string[] = [];
  for (const info of databases) {
    if (info.name === undefined || !info.name.startsWith(prefix)) continue;
    names.push(info.name);
  }
  return names;
}

export function incarnationIdFromDatabaseName(
  serverName: string,
  username: string,
  databaseName: string,
): string | null {
  const prefix = cacheUserPrefix(serverName, username);
  if (!databaseName.startsWith(prefix)) return null;
  const incarnationId = databaseName.slice(prefix.length);
  if (incarnationId.length === 0 || incarnationId.includes(":")) return null;
  return incarnationId;
}

export async function sweepServerCaches(
  serverName: string,
  liveDatabaseName: () => string | null,
): Promise<void> {
  const prefix = cacheDatabasePrefix(serverName);
  const databases = await indexedDB.databases();
  for (const info of databases) {
    if (info.name === undefined || !info.name.startsWith(prefix)) continue;
    const alive = liveDatabaseName();
    if (alive !== null && info.name === alive) continue;
    await deleteDatabaseNamed(info.name);
  }
}

export const storedAccountSchema = z.strictObject({
  timeZone: z.string(),
  openPlan: z.string().nullable(),
});

export type StoredAccount = z.infer<typeof storedAccountSchema>;

export const storedPlansSchema = z.strictObject({
  version: versionSchema,
  plans: planListSchema,
});

export type StoredPlans = Plans;

const storedGoalListSchema = z
  .array(goalRecordSchema)
  .refine(uniqueOn<GoalRecord, "id">("id"));

export const storedBacklogSchema = z.strictObject({
  version: versionSchema,
  goals: storedGoalListSchema,
  blocks: dependencyEdgeListSchema,
  parents: parentLinkListSchema,
  tracks: wireTrackListSchema,
  schedule: schedulePlacementListSchema,
  dues: dueRowListSchema,
  cycleReviews: z.array(
    z.strictObject({
      cycle: z.string(),
      outcome: z.string(),
      remarks: z.array(
        z.strictObject({
          atMs: z.number(),
          text: z.string(),
        }),
      ),
      finished: z.boolean(),
    }),
  ),
  goalOutcomes: z.array(
    z.strictObject({
      goal: z.string(),
      outcome: z.string(),
    }),
  ),
});

export type StoredBacklog = {
  readonly version: number;
  readonly goals: readonly GoalRecord[];
  readonly blocks: readonly DependencyEdge[];
  readonly parents: readonly ParentLink[];
  readonly tracks: readonly WireTrackRow[];
  readonly schedule: readonly SchedulePlacement[];
  readonly dues: readonly DueRow[];
  readonly cycleReviews: readonly {
    readonly cycle: string;
    readonly outcome: string;
    readonly remarks: readonly {
      readonly atMs: number;
      readonly text: string;
    }[];
    readonly finished: boolean;
  }[];
  readonly goalOutcomes: readonly {
    readonly goal: string;
    readonly outcome: string;
  }[];
};

export interface CacheSnapshot {
  readonly account: StoredAccount;
  readonly plans: StoredPlans;
  readonly backlog: StoredBacklog | null;
}

export function encodeBacklog(state: Backlog): StoredBacklog {
  return {
    version: state.version,
    goals: [...state.goals.values()],
    blocks: state.blocks,
    parents: state.parents,
    tracks: state.tracks,
    schedule: state.schedule,
    dues: state.dues,
    cycleReviews: cycleReviewRows(state.notes),
    goalOutcomes: goalOutcomeRows(state.notes),
  };
}

export function decodeBacklog(stored: StoredBacklog): Backlog {
  return {
    version: stored.version,
    goals: new Map(stored.goals.map((goal) => [goal.id, goal])),
    blocks: stored.blocks,
    parents: stored.parents,
    tracks: stored.tracks,
    schedule: stored.schedule,
    dues: stored.dues,
    notes: reviewNotesFromRows({
      cycleReviews: stored.cycleReviews,
      goalOutcomes: stored.goalOutcomes,
    }),
  };
}
export class CacheStore {
  readonly username: string;
  readonly incarnationId: string;
  readonly databaseName: string;
  private readonly openDatabases = new Set<IDBDatabase>();
  private tail: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(serverName: string, username: string, incarnationId: string) {
    this.username = username;
    this.incarnationId = incarnationId;
    this.databaseName = cacheDatabaseName(serverName, username, incarnationId);
  }

  load(): Promise<CacheSnapshot | null> {
    return this.enqueue(() => this.read());
  }

  loadBacklog(plan: string): Promise<StoredBacklog | null> {
    return this.enqueue(() =>
      this.transact("readonly", async (stores) => {
        const value = await requestResult(stores.backlogs.get(plan));
        if (value === undefined) return null;
        return parseStoredBacklog(value);
      }),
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
    await this.emptyStores();
    await this.deleteDatabase();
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

  private async read(): Promise<CacheSnapshot | null> {
    return this.transact("readonly", async (stores) => {
      const accountValue = await requestResult(stores.meta.get("account"));
      if (accountValue === undefined) return null;
      const account = parseStoredAccount(accountValue);
      const plansValue = await requestResult(stores.plans.get("list"));
      let plans: StoredPlans;
      if (plansValue === undefined) plans = { version: 0, plans: [] };
      else plans = parseStoredPlans(plansValue);
      let backlog: StoredBacklog | null = null;
      if (account.openPlan !== null) {
        const backlogValue = await requestResult(
          stores.backlogs.get(account.openPlan),
        );
        if (backlogValue !== undefined)
          backlog = parseStoredBacklog(backlogValue);
      }
      return { account, plans, backlog };
    });
  }

  private async transact<T>(
    mode: IDBTransactionMode,
    work: (stores: {
      meta: IDBObjectStore;
      plans: IDBObjectStore;
      backlogs: IDBObjectStore;
    }) => Promise<T>,
  ): Promise<T> {
    const db = await this.openDatabase();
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
      this.openDatabases.delete(db);
      db.close();
    }
  }

  private openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.databaseName, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
        if (!db.objectStoreNames.contains("plans"))
          db.createObjectStore("plans");
        if (!db.objectStoreNames.contains("backlogs"))
          db.createObjectStore("backlogs");
      };
      request.onsuccess = () => {
        const db = request.result;
        this.openDatabases.add(db);
        db.onversionchange = () => {
          this.openDatabases.delete(db);
          db.close();
        };
        resolve(db);
      };
      request.onerror = () =>
        reject(errorOf(request.error, "indexedDB open failed"));
    });
  }

  private async emptyStores(): Promise<void> {
    const db = await this.openDatabase();
    try {
      if (!db.objectStoreNames.contains("meta")) return;
      const transaction = db.transaction(
        ["meta", "plans", "backlogs"],
        "readwrite",
      );
      transaction.objectStore("meta").clear();
      transaction.objectStore("plans").clear();
      transaction.objectStore("backlogs").clear();
      await transactionDone(transaction);
    } finally {
      this.openDatabases.delete(db);
      db.close();
    }
  }

  private deleteDatabase(): Promise<void> {
    for (const db of this.openDatabases) db.close();
    this.openDatabases.clear();
    return deleteDatabaseNamed(this.databaseName);
  }
}

export function deleteCacheDatabase(databaseName: string): Promise<void> {
  return deleteDatabaseNamed(databaseName);
}

function deleteDatabaseNamed(databaseName: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName);
    const timer = setTimeout(
      () => reject(new Error("indexedDB delete blocked")),
      2000,
    );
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
    request.onerror = () =>
      reject(errorOf(request.error, "indexedDB request failed"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(errorOf(transaction.error, "indexedDB transaction failed"));
    transaction.onabort = () =>
      reject(errorOf(transaction.error, "indexedDB transaction aborted"));
  });
}

function errorOf(error: DOMException | null, fallback: string): Error {
  if (error === null) return new Error(fallback);
  return error;
}

export function parseStoredAccount(value: unknown): StoredAccount {
  return storedAccountSchema.parse(value);
}

export function parseStoredPlans(value: unknown): StoredPlans {
  return storedPlansSchema.parse(value);
}

export function parseStoredBacklog(value: unknown): StoredBacklog | null {
  const parsed = storedBacklogSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
