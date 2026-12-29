import "fake-indexeddb/auto";
import { openDB } from "idb";
import { expect, test, vi } from "vitest";
import { EMPTY_PLAN_TABLES } from "../../src/domain/planTables.ts";
import { createIndexedDbReplicaStore } from "../../src/replica/indexedDbReplicaStore.ts";
import type { OutboxEntry } from "../../src/replica/replica.ts";

type Open = (
  name: string,
  version: number,
  callbacks: { readonly blocked: () => void },
) => Promise<unknown>;

const { openDatabase } = vi.hoisted(() => ({ openDatabase: vi.fn<Open>() }));

vi.mock("idb", async (importOriginal) => {
  const idb = await importOriginal<typeof import("idb")>();
  openDatabase.mockImplementation(idb.openDB);
  return { ...idb, openDB: openDatabase };
});

const PROFILE = { username: "ada", timeZone: "UTC", email: null };

test("edits that cannot be read are counted and kept", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const store = createIndexedDbReplicaStore("unreadable");
  await store.activateAccount(PROFILE);

  const connection = await openDB("unreadable");
  await connection.put("outbox", { idempotencyKey: "from-another-version" });
  await connection.put("conflicts", { id: "from-another-version" });

  expect(await store.load()).toMatchObject({
    outbox: [],
    conflicts: [],
    unreadableEditCount: 2,
  });
  expect(await connection.count("outbox")).toBe(1);
  expect(logged).toHaveBeenCalledTimes(2);
  connection.close();
  await store.close();
  logged.mockRestore();
});

async function rowCount(name: string): Promise<number> {
  const connection = await openDB(name);
  const counts = await Promise.all(
    [...connection.objectStoreNames].map((store) => connection.count(store)),
  );
  connection.close();
  return counts.reduce((total, count) => total + count, 0);
}

const EDIT: OutboxEntry = {
  idempotencyKey: "key",
  sequence: 1,
  enqueuedAtMs: 0,
  change: {
    scope: "plans",
    command: { command: "clearPlanTimeZone", plan: "plan" },
  },
};

test("clearing leaves no row in any store", async () => {
  const store = createIndexedDbReplicaStore("cleared");
  await store.activateAccount(PROFILE);
  await store.transact(() => [{ kind: "enqueue", entry: EDIT }]);
  expect(await rowCount("cleared")).toBeGreaterThan(0);
  expect((await store.clear(() => false)).outbox).toHaveLength(1);
  expect(await store.clear(() => true)).toMatchObject({
    account: null,
    outbox: [],
  });
  expect(await rowCount("cleared")).toBe(0);
  await store.close();
});

test("only another account loses the stored edits", async () => {
  const store = createIndexedDbReplicaStore("switched");
  await store.activateAccount(PROFILE);
  await store.transact(() => [{ kind: "enqueue", entry: EDIT }]);
  expect((await store.activateAccount(PROFILE)).outbox).toHaveLength(1);
  await store.activateAccount({ ...PROFILE, username: "eve" });
  expect((await store.activateAccount(PROFILE)).outbox).toEqual([]);
  await store.close();
});

test("storage held at an older version by another tab fails, then recovers", async () => {
  const held = await openDB("held", 1);
  const close = vi.spyOn(held, "close");
  openDatabase.mockImplementationOnce((_name, _version, callbacks) => {
    callbacks.blocked();
    return Promise.resolve(held);
  });
  const store = createIndexedDbReplicaStore("released");
  await expect(store.load()).rejects.toThrow("Another tab");
  await vi.waitFor(() => {
    expect(close).toHaveBeenCalledOnce();
  });
  expect((await store.activateAccount(PROFILE)).account?.username).toBe("ada");
  await store.close();
});

test("the first version's rows survive, but only of the active account", async () => {
  const account = {
    username: "ada",
    timeZone: "UTC",
    planList: null,
    lastSyncedAtMs: 5,
  };
  const unreadable = { id: "from-another-version" };
  const first = await openDB("migrated", 1, {
    upgrade: (database) => {
      database.createObjectStore("meta").put("ada", "activeAccount");
      const accounts = database.createObjectStore("accounts");
      accounts.put(account, "ada");
      accounts.put({ ...account, username: "eve" }, "eve");
      database.createObjectStore("plans", {
        keyPath: ["account", "value.plan"],
      });
      const outbox = database.createObjectStore("outbox", {
        keyPath: "value.idempotencyKey",
      });
      outbox.put({ account: "ada", value: EDIT });
      outbox.put({
        account: "eve",
        value: { ...EDIT, idempotencyKey: "eve's" },
      });
      database
        .createObjectStore("conflicts", { keyPath: "value.id" })
        .put({ account: "ada", value: unreadable });
    },
  });
  first.close();

  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const store = createIndexedDbReplicaStore("migrated");
  expect(await store.load()).toMatchObject({
    account,
    outbox: [EDIT],
    unreadableEditCount: 1,
  });
  await store.close();
  logged.mockRestore();
});

test("storage of the first version without an account opens empty", async () => {
  const first = await openDB("migrated-empty", 1, {
    upgrade: (database) => {
      for (const name of ["meta", "accounts", "plans", "outbox", "conflicts"]) {
        database.createObjectStore(name);
      }
    },
  });
  first.close();
  const store = createIndexedDbReplicaStore("migrated-empty");
  expect(await store.load()).toMatchObject({ account: null, outbox: [] });
  await store.close();
});

test("plans stored before accents and track scales open with neither", async () => {
  const listing = {
    plan: "plan",
    name: "Studio",
    createdAt: "2026-01-01T00:00:00Z",
    timeZone: null,
    effectiveTimeZone: "UTC",
  };
  const { trackScales: _trackScales, ...tables } = EMPTY_PLAN_TABLES;
  const second = await openDB("unaccented", 2, {
    upgrade: (database) => {
      database.createObjectStore("account").put(
        {
          username: "ada",
          timeZone: "UTC",
          planList: { version: 1, plans: { plan: listing } },
          lastSyncedAtMs: 5,
        },
        "account",
      );
      database
        .createObjectStore("plans", { keyPath: "plan" })
        .put({ plan: "plan", version: 1, tables });
      database.createObjectStore("outbox", { keyPath: "idempotencyKey" });
      database.createObjectStore("conflicts", { keyPath: "id" });
    },
  });
  second.close();
  const store = createIndexedDbReplicaStore("unaccented");
  const loaded = await store.load();
  expect(loaded.account?.planList?.plans.plan).toEqual({
    ...listing,
    accent: null,
  });
  expect(loaded.plans.plan?.tables).toEqual(EMPTY_PLAN_TABLES);
  await store.close();
});
